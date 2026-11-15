import { Module } from '@nestjs/common';
import { AddressService } from './address.service';
import { AddressController } from './address.controller';
import { GeocodingService } from 'src/utils/serviceGeoLoc/geocoding.service';

@Module({
  controllers: [AddressController],
  providers: [AddressService, GeocodingService],
  exports: [AddressService],
})
export class AddressModule {}
