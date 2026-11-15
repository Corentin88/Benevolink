import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { MediaAssociationService } from './media_association.service';
import { CreateMediaAssociationDto } from './dto/create-media_association.dto';
import { UpdateMediaAssociationDto } from './dto/update-media_association.dto';
import { Roles } from 'src/utils/decorators/roles.decorators';
import { media_association, user_role } from 'prisma/generated/prisma/client';

@Roles(user_role.admin)
@Controller('media-association')
export class MediaAssociationController {
  constructor(
    private readonly mediaAssociationService: MediaAssociationService,
  ) {}

  @Post()
  create(@Body() createMediaAssociationDto: CreateMediaAssociationDto) {
    return this.mediaAssociationService.create(createMediaAssociationDto);
  }

  @Get()
  async findAll(): Promise<media_association[]> {
    return this.mediaAssociationService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string): Promise<media_association> {
    return this.mediaAssociationService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateMediaAssociationDto: UpdateMediaAssociationDto,
  ) {
    return this.mediaAssociationService.update(+id, updateMediaAssociationDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<void> {
    return this.mediaAssociationService.remove(+id);
  }
}
