import { Module } from '@nestjs/common';
import { ResourceAccessModule } from 'src/auth/access/resource-access.module';
import { ReviewModule } from 'src/review/review.module';
import { CandidateLoader } from './candidate-loader.service';
import { DiscoveryController } from './discovery.controller';
import { DiscoveryJobsService } from './discovery-jobs.service';
import { DiscoveryService } from './discovery.service';
import { EngagementCalendarService } from './engagement-calendar.service';
import { EventMediaService } from './event-media.service';
import { FavoritesService } from './favorites.service';
import { GeoService } from './geo.service';
import { HomeService } from './home.service';
import { MeService } from './me.service';
import { PersonalProfileService } from './personal-profile.service';
import { SavedSearchService } from './saved-search.service';
import { VocabularyService } from './vocabulary.service';

/** Lot 8 : découverte, carte, favoris, suivis, recherches enregistrées, calendrier, galerie. */
@Module({
  imports: [ResourceAccessModule, ReviewModule],
  controllers: [DiscoveryController],
  providers: [
    CandidateLoader,
    VocabularyService,
    PersonalProfileService,
    DiscoveryService,
    HomeService,
    GeoService,
    FavoritesService,
    SavedSearchService,
    MeService,
    EngagementCalendarService,
    EventMediaService,
    DiscoveryJobsService,
  ],
  exports: [EventMediaService, CandidateLoader],
})
export class DiscoveryModule {}
