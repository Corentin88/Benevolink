import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { user_role } from 'prisma/generated/prisma/enums';
import type {
  AuthenticatedRequest,
  OptionalAuthRequest,
} from 'src/auth/authenticated-request';
import { Public } from 'src/utils/decorators/public-decorators';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { DiscoveryService } from './discovery.service';
import { asText } from './discovery-rules';
import { EngagementCalendarService } from './engagement-calendar.service';
import {
  EventMediaService,
  MEDIA_MAX_BYTES,
  type UploadedMedia,
} from './event-media.service';
import { FavoritesService } from './favorites.service';
import { GeoService } from './geo.service';
import { HomeService } from './home.service';
import { MeService, type PlaceInput } from './me.service';
import type { DiscoveryPrefs } from './personal-profile.service';
import { SavedSearchService } from './saved-search.service';

const PUBLIC = {
  allowRoles: ['guest', user_role.admin, user_role.volunteer] as (
    | 'guest'
    | user_role
  )[],
};
const uid = (req: OptionalAuthRequest) => req.user?.userId ?? null;

/**
 * Routes du lot 8 (découverte, carte, favoris, personnalisation). Lectures publiques : le jeton
 * éventuel ne fait qu'ajouter l'état des favoris du compte. Tout le reste est privé au compte
 * connecté (jamais d'accès aux données d'un autre compte : identifiant toujours tiré du jeton).
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class DiscoveryController {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly home: HomeService,
    private readonly geo: GeoService,
    private readonly favorites: FavoritesService,
    private readonly searches: SavedSearchService,
    private readonly me: MeService,
    private readonly calendar: EngagementCalendarService,
    private readonly media: EventMediaService,
  ) {}

  // ── Découverte publique ──

  @Public(PUBLIC)
  @Get('discovery/search')
  search(
    @Req() req: OptionalAuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.discovery.search(query, uid(req));
  }

  @Public(PUBLIC)
  @Get('discovery/map')
  map(
    @Req() req: OptionalAuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.discovery.map(query, uid(req));
  }

  @Public(PUBLIC)
  @Get('discovery/suggest')
  suggest(@Query('q') q: string) {
    return this.discovery.suggest(q);
  }

  @Public(PUBLIC)
  @Get('discovery/preview/:id')
  preview(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.discovery.preview(id, uid(req));
  }

  @Public(PUBLIC)
  @Get('discovery/filters')
  filters() {
    return this.discovery.filters();
  }

  @Public(PUBLIC)
  @Get('discovery/organizations')
  organizations(@Query('q') q: string) {
    return this.discovery.organizations(q);
  }

  @Public(PUBLIC)
  @Get('discovery/events/:id/similar')
  similar(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.discovery.similar(id, uid(req));
  }

  @Public(PUBLIC)
  @Get('discovery/home')
  homePage(
    @Req() req: OptionalAuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.home.home(query, uid(req));
  }

  @Public(PUBLIC)
  @Get('discovery/home/sections')
  homeSections(
    @Req() req: OptionalAuthRequest,
    @Query() query: Record<string, unknown>,
  ) {
    return this.home.sections(asText(query.keys), query, uid(req));
  }

  @Public(PUBLIC)
  @Get('geo/search')
  geoSearch(@Query('q') q: string) {
    return this.geo.search(q);
  }

  @Public(PUBLIC)
  @Get('geo/reverse')
  geoReverse(@Query('lat') lat: string, @Query('lng') lng: string) {
    return this.geo.reverse(lat, lng);
  }

  // ── Favoris et suivis ──

  @Get('favorites/ids')
  favoriteIds(@Req() req: AuthenticatedRequest) {
    return this.favorites.ids(req.user.userId);
  }

  @Get('favorites')
  favoriteList(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, string>,
  ) {
    return this.favorites.list(
      req.user.userId,
      query.tab,
      query.scope,
      query.page,
    );
  }

  @Put('favorites/events/:id')
  addEvent(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.setEvent(req.user.userId, id, true);
  }

  @Delete('favorites/events/:id')
  removeEvent(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.setEvent(req.user.userId, id, false);
  }

  @Put('favorites/slots/:id')
  addSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.setSlot(req.user.userId, id, true);
  }

  @Delete('favorites/slots/:id')
  removeSlot(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.setSlot(req.user.userId, id, false);
  }

  @Put('club/:id/follow')
  follow(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.setFollow(req.user.userId, id, true);
  }

  @Delete('club/:id/follow')
  unfollow(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.setFollow(req.user.userId, id, false);
  }

  @Public(PUBLIC)
  @Get('club/:id/followers')
  followers(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.favorites.followers(id, uid(req));
  }

  // ── Recherches enregistrées ──

  @Get('saved-searches')
  savedSearches(@Req() req: AuthenticatedRequest) {
    return this.searches.list(req.user.userId);
  }

  @Post('saved-searches')
  createSearch(
    @Req() req: AuthenticatedRequest,
    @Body() body: Record<string, unknown>,
  ) {
    return this.searches.create(req.user.userId, body);
  }

  @Patch('saved-searches/:id')
  updateSearch(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Record<string, unknown>,
  ) {
    return this.searches.update(req.user.userId, id, body);
  }

  @Post('saved-searches/:id/duplicate')
  duplicateSearch(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.searches.duplicate(req.user.userId, id);
  }

  @Delete('saved-searches/:id')
  @HttpCode(204)
  async deleteSearch(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.searches.remove(req.user.userId, id);
  }

  @Post('saved-searches/:id/seen')
  @HttpCode(204)
  async seenSearch(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.searches.seen(req.user.userId, id);
  }

  // ── Données privées du compte ──

  @Get('me/places')
  places(@Req() req: AuthenticatedRequest) {
    return this.me.places(req.user.userId);
  }

  @Post('me/places')
  createPlace(@Req() req: AuthenticatedRequest, @Body() body: PlaceInput) {
    return this.me.createPlace(req.user.userId, body);
  }

  @Patch('me/places/:id')
  updatePlace(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: PlaceInput,
  ) {
    return this.me.updatePlace(req.user.userId, id, body);
  }

  @Delete('me/places/:id')
  @HttpCode(204)
  async deletePlace(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.me.deletePlace(req.user.userId, id);
  }

  @Get('me/discovery-preferences')
  preferences(@Req() req: AuthenticatedRequest) {
    return this.me.preferences(req.user.userId);
  }

  @Patch('me/discovery-preferences')
  updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() body: Partial<DiscoveryPrefs>,
  ) {
    return this.me.updatePreferences(req.user.userId, body);
  }

  @Get('me/search-history')
  history(@Req() req: AuthenticatedRequest) {
    return this.me.history(req.user.userId);
  }

  @Post('me/search-history')
  addHistory(@Req() req: AuthenticatedRequest, @Body('query') query: string) {
    return this.me.addHistory(req.user.userId, query);
  }

  @Delete('me/search-history/:id')
  @HttpCode(204)
  async deleteHistoryEntry(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    await this.me.deleteHistory(req.user.userId, id);
  }

  @Delete('me/search-history')
  @HttpCode(204)
  async clearHistory(@Req() req: AuthenticatedRequest) {
    await this.me.deleteHistory(req.user.userId);
  }

  // ── Calendrier des engagements ──

  @Get('engagements/calendar')
  engagements(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, string>,
  ) {
    return this.calendar.calendar(
      req.user.userId,
      query.from,
      query.to,
      query.favorites === '1',
    );
  }

  @Get('engagements/calendar.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="benevolink-engagements.ics"',
  )
  @Header('Cache-Control', 'private, no-store')
  ics(@Req() req: AuthenticatedRequest) {
    return this.calendar.ics(req.user.userId);
  }

  // ── Galerie des événements ──

  @Get('event/:id/media')
  teamMedia(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.media.teamList(id, req.user);
  }

  @Post('event/:id/media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MEDIA_MAX_BYTES, files: 1, fields: 2, parts: 3 },
    }),
  )
  upload(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: UploadedMedia | undefined,
  ) {
    return this.media.upload(id, req.user, file);
  }

  @Put('event/:id/media/order')
  reorder(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body('ids') ids: unknown,
  ) {
    return this.media.reorder(id, req.user, ids);
  }

  @Patch('media/:id')
  updateMedia(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body('alt') alt: unknown,
  ) {
    return this.media.update(id, req.user, alt);
  }

  @Delete('media/:id')
  removeMedia(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.media.remove(id, req.user);
  }

  /** Variante d'image (droits revérifiés à chaque accès ; aucun fichier non analysé servi). */
  @Public(PUBLIC)
  @Get('media/:id/w/:width')
  async mediaContent(
    @Req() req: OptionalAuthRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('width', ParseIntPipe) width: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.media.content(id, width, req.user);
    res.set({
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': file.cacheControl,
      'Cross-Origin-Resource-Policy': file.cacheControl.startsWith('public')
        ? 'cross-origin'
        : 'same-site',
    });
    return new StreamableFile(file.stream);
  }
}
