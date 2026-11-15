import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateClubDto } from './dto/create-club.dto';
import { UpdateClubDto } from './dto/update-club.dto';
import { PrismaService } from 'prisma/prisma.service';
import { AddressService } from '../address/address.service';
import { DomainService } from '../domain/domain.service';
import { organization, user_role } from 'prisma/generated/prisma/client';
import { UserService } from '../user/user.service';
import { AdminClubSummary, ClubResponse } from './interfaces/clubResponse';

@Injectable()
export class ClubService {
  constructor(
    private prismaService: PrismaService,
    private addressService: AddressService,
    private domainService: DomainService,
    private userService: UserService,
  ) {}
  async create(createClubDto: CreateClubDto, userId: number) {
    console.log('USER ID:', userId);
    //address de CreateAddressDto, tableau de domain, ..rest(le reste de CreateClubDto)

    const { address, domains, media, ...rest } = createClubDto;

    //création de l'address pour obtenir un id
    const createdAddress = await this.addressService.create(address);
    //vérification des domaines existants, sinon 'Autre'
    const clubDomains = domains && domains.length > 0 ? domains : ['Autre'];
    for (const domain of clubDomains) {
      await this.domainService.findOne(domain); // lève NotFoundException si le domaine n'existe pas
    }
    const DEFAULT_CLUB_IMAGE_URL =
      'https://www.bing.com/th/id/OIP.hhG7Yv-MdGWW_ZPqs18FlAHaCl?w=417&h=211&c=8&rs=1&qlt=90&o=6&dpr=1.2&pid=3.1&rm=2';
    //Gestion du média par défaut
    const mediaUrls =
      media && media.length > 0 ? media : [DEFAULT_CLUB_IMAGE_URL];
    //création du club

    const club = await this.prismaService.organization.create({
      data: {
        ...rest,
        user: { connect: { id: userId } }, //association de l'utilisateur, connect sert à lier l'utilisateur à l'organization
        address: { connect: { id: createdAddress.id } }, //association de l'address, connect sert à lier l'address à l'organization
        domain_organization: {
          create: clubDomains.map((domain) => ({ domain_name: domain })), //association des domaines(domain_organization)
        },
        media_association: {
          create: mediaUrls.map((url, index) => ({
            title: `Image ${index + 1} du club`,
            url,
          })),
        },
      },
      select: {
        // Sélection des champs spécifiques
        id: true,
        name: true,
        description: true,
        is_public: true,
        created_at: true,
        updated_at: true,

        user: {
          select: {
            id: true,
            role: true,
          },
        },

        address: true,
        domain_organization: true,
        media_association: true,
      },
    });
    return club;
  }
  //tout les clubs
  // Liste d'administration (route réservée aux admins) : uniquement les champs
  // utiles à la supervision, sans description ni données personnelles du profil.
  async findAll(): Promise<AdminClubSummary[]> {
    return this.prismaService.organization.findMany({
      orderBy: { created_at: 'desc' },
      select: {
        id: true,
        name: true,
        is_public: true,
        created_at: true,
        address: { select: { city: true, postal_code: true } },
        user: { select: { id: true, mail: true } },
        _count: { select: { event: true } },
      },
    });
  }

  //tout les clubs d'un utilisateur
  async findAllByOwner(userId: number): Promise<ClubResponse[]> {
    const clubs = await this.prismaService.organization.findMany({
      where: {
        user_id: userId,
        is_public: true,
      },
      select: {
        id: true,
        name: true,
        description: true,
        is_public: true,
        user_id: true,
        address: {
          select: {
            id: true,
            num: true,
            street: true,
            city: true,
            postal_code: true,
            country: true,
          },
        },
        domain_organization: {
          select: {
            domain_name: true,
          },
        },
        media_association: {
          where: {
            event_id: null,
          },
          select: {
            id: true,
            title: true,
            url: true,
          },
        },
      },
    });
    return clubs.map((club) => {
      const { domain_organization, media_association, ...rest } = club;
      return {
        ...rest,
        domains: domain_organization.map((domain) => domain.domain_name),
        medias: media_association,
      };
    });
  }
  //tout les clubs public
  async findAllIsPublicTrue(): Promise<organization[]> {
    return this.prismaService.organization.findMany({
      where: { is_public: true },
    });
  }
  //tout les clubs non public
  async findAllIsPublicFalse(): Promise<organization[]> {
    return this.prismaService.organization.findMany({
      where: { is_public: false },
    });
  }
  async findOne(id: number): Promise<ClubResponse> {
    const club = await this.prismaService.organization.findUnique({
      where: { id },
      //on sélectionne les champs spécifiques
      select: {
        id: true,
        name: true,
        description: true,
        is_public: true,
        user_id: true,
        // adresse complète
        address: {
          select: {
            id: true,
            num: true,
            street: true,
            city: true,
            postal_code: true,
            country: true,
          },
        },
        //domaines
        domain_organization: {
          select: {
            domain_name: true,
          },
        },
        //médias
        media_association: {
          where: {
            organization_id: id,
            event_id: null,
          },
          select: {
            id: true,
            title: true,
            url: true,
          },
          orderBy: {
            id: 'asc',
          },
          take: 1, //prend la première image
        },

        //***************************************** */
        //profil organisateur pour afficher son nom et prénom

        //******************************************* */
      },
    });

    if (!club) {
      throw new NotFoundException('Club not found');
    }
    const { domain_organization, media_association, ...rest } = club;
    return {
      ...rest,
      domains: domain_organization.map((domain) => domain.domain_name),
      medias: media_association,
    };
  }
  //vérifie si l'utilisateur est le propriétaire du club ou si c'est un admin
  async findOneByOwner(id: number, userId: number, userRole: user_role) {
    const club = await this.prismaService.organization.findUnique({
      where: { id },
      select: { user_id: true }, //on ne sélectionne que l'id de l'utilisateur
    });
    if (!club) {
      throw new NotFoundException('Club not found');
    }

    if (club.user_id !== userId && userRole !== user_role.admin) {
      throw new ForbiddenException(
        'You are not authorized to perform this action',
      );
    }

    return club;
  }

  async update(
    id: number,
    updateClubDto: UpdateClubDto,
    userId: number,
    userRole: user_role,
  ): Promise<organization> {
    await this.findOneByOwner(id, userId, userRole);
    //destructuration de updateClubDto
    const { domains, address, media, ...clubData } = updateClubDto; //on sépare les domaines, l'address et les médias des autres données

    const clubDomains = domains && domains.length > 0 ? domains : ['Autre'];
    // On ne modifie que l'adresse rattachée au club : l'id éventuellement transmis est ignoré
    const { id: _ignoredAddressId, ...addressData } = (address ??
      {}) as Partial<typeof address>;

    return this.prismaService.organization.update({
      where: { id },
      data: {
        ...clubData,
        domain_organization: {
          deleteMany: {}, //suppression des domaines existants
          create: clubDomains.map((domain) => ({ domain_name: domain })), //association des domaines(domain_organization)
        },
        ...(address ? { address: { update: addressData } } : {}), //mise à jour de l'address
        ...(media && media.length > 0
          ? {
              media_association: {
                deleteMany: {},
                create: media.map((url, index) => ({
                  title: `Image ${index + 1} du club`,
                  url,
                })),
              },
            }
          : {}),
      },
    });
  }

  async remove(
    id: number,
    userId: number,
    userRole: user_role,
  ): Promise<organization> {
    await this.findOneByOwner(id, userId, userRole);

    return this.prismaService.organization.update({
      where: { id },
      data: { is_public: false }, //on rend le club non public
    });
  }
}
