import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { AdminUpdateCredentialsDto } from './dto/update-user.dto';
import { PrismaService } from 'prisma/prisma.service';
import { user, user_role } from 'prisma/generated/prisma/client';
import { AuthService } from 'src/auth/auth.service';
import { AddressService } from 'src/address/address.service';
import { AccountSecurityService } from 'src/auth/account-security/account-security.service';

/** Champs internes jamais renvoyés par l'API. */
export const SAFE_USER_OMIT = { password: true, refreshToken: true } as const;
export type SafeUser = Omit<user, 'password' | 'refreshToken'>;

@Injectable()
export class UserService {
  constructor(
    private readonly prismaService: PrismaService,
    private addressService: AddressService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
    private readonly accountSecurity: AccountSecurityService,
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
    // Destructure pour séparer les champs qui nécessitent un traitement particulier (password et profil) du reste des champs
    const { password, profil, ...rest } = body;

    // Crée le user d'abord
    const userCreated = await this.prismaService.user.create({
      data: {
        ...rest,
        password: await this.authService.hash(password),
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

      const { address, ...profilData } = profil; // on retire l'address du profil pour pouvoir l'ajouter après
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

  findAll() {
    return this.prismaService.user.findMany({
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
      data.password = await this.authService.hash(dto.password);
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

  async remove(id: number): Promise<void> {
    // On vérifie que le user existe, sinon NotFoundException
    await this.findOne(id);

    // Prisma supprime dans le bon ordre grâce aux relations
    // mais MySQL avec des clés étrangères bloque si on ne supprime pas dans l'ordre
    // Donc on supprime manuellement les enfants avant le parent

    // 1. Feedbacks liés aux tâches de ce user
    await this.prismaService.feedback_organization.deleteMany({
      where: { user_id: id },
    });

    // 2. Assignations de tâches
    await this.prismaService.task_assign.deleteMany({
      where: { user_id: id },
    });

    // 3. Candidatures de tâches
    await this.prismaService.user_apply_task.deleteMany({
      where: { user_id: id },
    });

    // 4. Suivi de tâches
    await this.prismaService.task_tracking.deleteMany({
      where: { user_id: id },
    });

    // 5. Compétences du user
    await this.prismaService.user_skill.deleteMany({
      where: { user_id: id },
    });

    // 6. Profil (et son adresse sera orpheline mais pas bloquante)
    await this.prismaService.profil.deleteMany({
      where: { user_id: id },
    });

    // 7. Enfin, le user lui-même
    await this.prismaService.user.delete({
      where: { id },
    });
  }
  // Les jetons d'accès émis avec l'ancien rôle sont refusés par l'AuthGuard (SessionService) :
  // le client doit rafraîchir sa session et reçoit alors un jeton portant le nouveau rôle.
  async updateRole(id: number, role: user_role): Promise<SafeUser> {
    await this.findOne(id);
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
