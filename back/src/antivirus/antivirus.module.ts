import { Global, Module } from '@nestjs/common';
import { AntivirusService } from './antivirus.service';
import { FileStorageService } from './file-storage.service';
import { ImagePipelineService } from './image-pipeline.service';
import { StorageMonitorService } from './storage-monitor.service';
import { JustificationScanService } from './justification-scan.service';

/**
 * Lot 7g : antivirus (ClamAV), stockage privé des fichiers, analyse des justificatifs.
 * Recette UX : pipeline commun des images publiques et surveillance de l'espace disque.
 */
@Global()
@Module({
  providers: [
    AntivirusService,
    FileStorageService,
    JustificationScanService,
    ImagePipelineService,
    StorageMonitorService,
  ],
  exports: [
    AntivirusService,
    FileStorageService,
    JustificationScanService,
    ImagePipelineService,
    StorageMonitorService,
  ],
})
export class AntivirusModule {}
