export const DEMO_MAIL_DOMAIN = 'demo.benevolink.invalid';

export function isDemoAddress(mail: string): boolean {
  return mail.trim().toLowerCase().endsWith(`@${DEMO_MAIL_DOMAIN}`);
}
