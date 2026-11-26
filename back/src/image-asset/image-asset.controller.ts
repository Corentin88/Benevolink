import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { user_role } from 'prisma/generated/prisma/enums';
import type { UploadedImage } from 'src/antivirus/image-pipeline.service';
import { StorageMonitorService } from 'src/antivirus/storage-monitor.service';
import type { AuthenticatedRequest } from 'src/auth/authenticated-request';
import { Public } from 'src/utils/decorators/public-decorators';
import { Roles } from 'src/utils/decorators/roles.decorators';
import {
  IMAGE_RULES,
  ImageAssetService,
  type OrganizationImageKind,
} from './image-asset.service';

const PUBLIC = {
  allowRoles: ['guest', user_role.admin, user_role.volunteer] as (
    | 'guest'
    | user_role
  )[],
};

const kindOf = (raw: string): OrganizationImageKind => {
  if (raw === 'logo' || raw === 'cover') return raw;
  throw new BadRequestException('Type d’image inconnu');
};

/** Borne multipart : plus grand fichier source admis (couverture), contrôle fin par usage. */
const UPLOAD = FileInterceptor('file', {
  limits: {
    fileSize: IMAGE_RULES.organization_cover.maxBytes,
    files: 1,
    fields: 2,
    parts: 3,
  },
});

/**
 * Images téléversées hors galerie d'événement (recette UX) : logo et couverture d'association,
 * avatar. Lecture des variantes par jeton ; stockage de l'administration.
 */
@Controller()
@Roles(user_role.admin, user_role.volunteer)
export class ImageAssetController {
  constructor(
    private readonly images: ImageAssetService,
    private readonly monitor: StorageMonitorService,
  ) {}

  @Get('club/:id/images')
  organizationImages(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.images.organizationImages(id, req.user);
  }

  @Post('club/:id/images/:kind')
  @UseInterceptors(UPLOAD)
  uploadOrganization(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('kind') kind: string,
    @UploadedFile() file: UploadedImage | undefined,
  ) {
    return this.images.uploadOrganization(id, kindOf(kind), req.user, file);
  }

  /** Anciennes images par URL de l'association (retrait explicite par l'équipe) */
  @Delete('club/:id/images/legacy')
  removeLegacy(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.images.removeLegacyOrganization(id, req.user);
  }

  @Delete('club/:id/images/:kind')
  removeOrganization(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('kind') kind: string,
  ) {
    return this.images.removeOrganization(id, kindOf(kind), req.user);
  }

  @Get('account/avatar')
  myAvatar(@Req() req: AuthenticatedRequest) {
    return this.images.myAvatar(req.user);
  }

  @Post('account/avatar')
  @UseInterceptors(UPLOAD)
  uploadAvatar(
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: UploadedImage | undefined,
  ) {
    return this.images.uploadAvatar(req.user, file);
  }

  @Delete('account/avatar')
  removeAvatar(@Req() req: AuthenticatedRequest) {
    return this.images.removeAvatar(req.user);
  }

  /** Variante d'une image en service (jeton = clé aléatoire ; aucun fichier non analysé servi). */
  @Public(PUBLIC)
  @Get('images/:key/w/:width')
  content(
    @Param('key') key: string,
    @Param('width', ParseIntPipe) width: number,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.images.content(key, width).then((stream) => {
      res.set({
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        // URL changée à chaque remplacement : cache court, jamais partagé avec un intermédiaire
        'Cache-Control': 'private, max-age=3600',
        'Cross-Origin-Resource-Policy': 'same-site',
      });
      return new StreamableFile(stream);
    });
  }

  /** Occupation du disque et octets stockés par usage (administration). */
  @Roles(user_role.admin)
  @Get('admin/storage')
  storage() {
    return this.monitor.snapshot();
  }
}
