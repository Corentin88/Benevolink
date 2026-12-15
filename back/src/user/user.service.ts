import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { AdminUpdateCredentialsDto } from './dto/update-user.dto';
import { PrismaService } from 'prisma/prisma.service';
import { user, user_role } from 'prisma/generated/prisma/client';
import { hashSecret } from 'src/auth/password';
import { isDemoAddress } from 'src/public-demo/demo-address';
import { AddressService } from 'src/address/address.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';
import {
  AccountDeletionService,
  type DeletionOptions,
} from 'src/account/account-deletion.service';

/** Champs internes jamais renvoyés par l'API. */
export const SAFE_USER_OMIT = { password: true, refreshToken: true } as const;
export type SafeUser = Omit<user, 'password' | 'refreshToken'>;

@Injectable()
export class UserService {
  constructor(
    private readonly prismaService: PrismaService,
    private addressService: AddressService,
    private readonly accountSecurity: AccountSecurityService,
    private readonly accountDeletion: AccountDeletionService,
  ) {}

  async countByEmail(mail: string): Promise<number> {
    return this.prismaService.user.count({ where: { mail } });
  }

  /**
   * Création de compte (inscription publique ou back-office). Le compte n'est jamais créé
   * vérifié, y compris par un admin (le DTO n'expose pas `email_verified_at`) : un e-mail de
   * vérification est envoyé sans bloquer la réponse.
   */
  async create(body: CreateUserDto): Promise<SafeUser> {
    if (isDemoAddress(body.mail))
      throw new BadRequestException('Cette adresse e-mail est réservée.');
    // Destructure pour séparer les champs qui nécessitent un traitement particulier (password et profil) du reste des champs
    const { password, profil, ...rest } = body;

    // Crée le user d'abord
    const userCreated = await this.prismaService.user.create({
      data: {
        ...rest,
        password: await hashSecret(password),
      },
      omit: SAFE_USER_OMIT,
    });
    //si le profil est fourni, on crée le profil
    if (profil) {
      let addressId: number | undefined;

      // Crée l'adresse avec géocodage via le service AddressService
      if (profil.address) {
        const createdAddress = await this.addressService.create(profil.address);
        addressId = createdAddress.id;
      }

      // Adresse ajoutée après ; photo : téléversement seul (une URL transmise est ignorée)
      const { address, profil_picture: _url, ...profilData } = profil;
      // Crée le profil et connecte l'adresse
      await this.prismaService.profil.create({
        data: {
          ...profilData,
          user: { connect: { id: userCreated.id } },
          ...(addressId && { address: { connect: { id: addressId } } }),
        },
        include: { address: true },
      });
    }

    void this.accountSecurity.issueEmailVerification(userCreated.id);
    return userCreated;
  }

  async findByEmailOrThrow(mail: string): Promise<user | null> {
    return this.prismaService.user.findUnique({ where: { mail } });
  }

  /** Comptes actifs (les comptes supprimés, anonymisés, ne sont plus listés). */
  findAll() {
    return this.prismaService.user.findMany({
      where: { deleted_at: null },
      select: {
        id: true,
        mail: true,
        role: true,
        created_at: true,
        profil: {
          select: {
            first_name: true,
            last_name: true,
            profil_picture: true,
          },
        },
      },
    });
  }

  async findOne(id: number) {
    const user = await this.prismaService.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** Version expurgée (sans hash du mot de passe ni refresh token) destinée aux réponses API. */
  async findOnePublic(id: number): Promise<SafeUser> {
    const user = await this.prismaService.user.findUnique({
      where: { id },
      omit: SAFE_USER_OMIT,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** Usage interne (AuthService) : enregistre ou efface le hash du refresh token. */
  async setRefreshToken(id: number, hashedToken: string | null): Promise<void> {
    await this.prismaService.user.update({
      where: { id },
      data: { refreshToken: hashedToken },
      select: { id: true },
    });
  }

  /**
   * Modification de l'e-mail et/ou du mot de passe par un admin.
   * Un nouveau mot de passe révoque toutes les sessions ouvertes du compte.
   * Une nouvelle adresse n'est plus vérifiée : les liens envoyés à l'ancienne (vérification,
   * réinitialisation) deviennent caducs et un e-mail de vérification part à la nouvelle.
   */
  async updateCredentials(
    id: number,
    dto: AdminUpdateCredentialsDto,
  ): Promise<SafeUser> {
    const current = await this.findOne(id);
    if (current.demo_key) throw new ForbiddenException('Ce compte est fictif.');
    if (dto.mail && isDemoAddress(dto.mail))
      throw new BadRequestException('Cette adresse e-mail est réservée.');
    const data: {
      mail?: string;
      password?: string;
      refreshToken?: null;
      email_verified_at?: null;
    } = {};

    const mailChanged = dto.mail !== undefined && dto.mail !== current.mail;
    if (mailChanged) {
      if (await this.countByEmail(dto.mail!))
        throw new ConflictException('Email already exists');
      data.mail = dto.mail;
      data.email_verified_at = null;
    }

    if (dto.password) {
      data.password = await hashSecret(dto.password);
      data.refreshToken = null;
    }

    if (!mailChanged) {
      return this.prismaService.user.update({
        where: { id },
        data,
        omit: SAFE_USER_OMIT,
      });
    }
    const updated = await this.prismaService.$transaction(async (tx) => {
      const result = await tx.user.update({
        where: { id },
        data,
        omit: SAFE_USER_OMIT,
      });
      await this.accountSecurity.invalidateMailTokens(tx, id);
      return result;
    });
    void this.accountSecurity.issueEmailVerification(id);
    return updated;
  }

  /**
   * Suppression d'un compte par un administrateur (BL-IDENT-04) : même anonymisation que la
   * suppression par l'utilisateur — jamais de suppression physique ni de cascade sur l'historique.
   * Un admin ne peut supprimer ni son propre compte ni un autre compte administrateur.
   */
  async remove(
    id: number,
    actorId: number,
    options: DeletionOptions = {},
  ): Promise<{ deleted: true; archivedOrganizations: number[] }> {
    if (id === actorId) {
      throw new ForbiddenException(
        'Vous ne pouvez pas supprimer votre propre compte administrateur.',
      );
    }
    await this.findOne(id);
    return this.accountDeletion.deleteAccount(id, options);
  } // Les jetons d'accès émis avec l'ancien rôle sont refusés par l'AuthGuard (SessionService) :
  // le client doit rafraîchir sa session et reçoit alors un jeton portant le nouveau rôle.
  async updateRole(id: number, role: user_role): Promise<SafeUser> {
    if ((await this.findOne(id)).demo_key)
      throw new ForbiddenException('Ce compte est fictif.');
    return this.prismaService.user.update({
      where: { id },
      data: { role },
      omit: SAFE_USER_OMIT,
    });
  }
  async findOneWithDetails(id: number) {
    const user = await this.prismaService.user.findUnique({
      where: { id },
      select: {
        id: true,
        mail: true,
        role: true,
        created_at: true,
        profil: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            phone_number: true,
            profil_picture: true,
            address: {
              select: {
                id: true,
                street: true,
                city: true,
                postal_code: true,
                country: true,
              },
            },
          },
        },
        organization: {
          select: {
            id: true,
            name: true,
            _count: {
              select: {
                event: true,
              },
            },
            event: {
              select: {
                id: true,
                name: true,
                start: true,
                end: true,
                status: true,
              },
            },
          },
        },
        task_assign: {
          where: { status: { not: 'cancelled' as const } },
          select: {
            task: {
              select: {
                name: true,
                event: {
                  select: {
                    id: true,
                    name: true,
                    start: true,
                    end: true,
                    status: true,
                  },
                },
              },
            },
          },
          take: 10,
          orderBy: {
            created_at: 'desc',
          },
        },
        feedback_organization: {
          select: {
            recommendation: true,
            description: true,
            created_at: true,
            task: { select: { name: true } },
          },
          take: 10,
          orderBy: { created_at: 'desc' },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }
}
