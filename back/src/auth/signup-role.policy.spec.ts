import { ForbiddenException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import { assertSelfAssignableRole } from './signup-role.policy';

describe('assertSelfAssignableRole (S2)', () => {
  it("autorise l'inscription publique en bénévole", () => {
    expect(() => assertSelfAssignableRole(user_role.volunteer)).not.toThrow();
  });

  it("refuse l'ancien rôle organisateur (supprimé au jalon 2c)", () => {
    expect(() => assertSelfAssignableRole('organisator' as any)).toThrow(
      ForbiddenException,
    );
  });

  it("refuse toujours le rôle admin à l'inscription publique", () => {
    expect(() => assertSelfAssignableRole(user_role.admin)).toThrow(
      ForbiddenException,
    );
  });

  it('refuse une valeur de rôle inconnue', () => {
    expect(() => assertSelfAssignableRole('superadmin' as any)).toThrow(
      ForbiddenException,
    );
  });
});
