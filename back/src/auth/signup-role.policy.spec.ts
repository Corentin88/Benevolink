import { ForbiddenException } from '@nestjs/common';
import { user_role } from 'prisma/generated/prisma/enums';
import { assertSelfAssignableRole } from './signup-role.policy';

describe('assertSelfAssignableRole (S2)', () => {
  it.each([user_role.volunteer, user_role.organisator])(
    "autorise l'inscription publique en %s",
    (role) => {
      expect(() => assertSelfAssignableRole(role)).not.toThrow();
    },
  );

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
