import { Global, Module } from '@nestjs/common';
import { AntivirusService } from './antivirus.service';
import { FileStorageService } from './file-storage.service';
import { JustificationScanService } from './justification-scan.service';

/** Lot 7g : antivirus (ClamAV), stockage privé des fichiers, analyse des justificatifs. */
@Global()
@Module({
  providers: [AntivirusService, FileStorageService, JustificationScanService],
  exports: [AntivirusService, FileStorageService, JustificationScanService],
})
export class AntivirusModule {}
