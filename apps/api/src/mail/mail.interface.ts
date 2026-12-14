export interface MailDeliveryService {
  sendEmailVerification(email: string, rawToken: string): Promise<void>;
  sendPasswordReset(email: string, rawToken: string): Promise<void>;
  sendAdminInvitation(
    email: string,
    rawToken: string,
    role: string,
  ): Promise<void>;
  /** A short notice with one link (e.g. "Emerald is live"); path is on the site, like /emerald */
  sendNotice(email: string, subject: string, message: string, linkPath: string, linkLabel: string): Promise<void>;
}
