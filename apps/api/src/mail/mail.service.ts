import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import { MailDeliveryService } from "./mail.interface";

@Injectable()
export class NodemailerMailDeliveryService implements MailDeliveryService {
  private readonly logger = new Logger(NodemailerMailDeliveryService.name);
  private transporter: nodemailer.Transporter;
  private readonly fromAddress: string;

  constructor(private configService: ConfigService) {
    this.fromAddress = process.env.SMTP_FROM || "noreply@thequeue.com";

    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "localhost",
      port: parseInt(process.env.SMTP_PORT || "1025", 10),
      auth: process.env.SMTP_USER
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          }
        : undefined,
    });
  }

  /** Whether a mail server is set up (SMTP_HOST); without one, no email can be sent */
  status() {
    const host = process.env.SMTP_HOST || null;
    return { configured: Boolean(host), host, from: this.fromAddress };
  }

  async sendTestEmail(email: string): Promise<void> {
    const text = "This is a test email from TheQueue. If you got it, email is working.";
    await this.sendMail(email, "TheQueue test email", text, `<p>${text}</p>`);
  }

  async sendEmailVerification(email: string, rawToken: string): Promise<void> {
    const verificationUrl = `${this.configService.get<string>("NEXT_PUBLIC_WEB_URL")}/verify-email?token=${rawToken}`;

    const text = `Please verify your email for TheQueue by visiting this link: ${verificationUrl}`;
    const html = `<p>Please verify your email for TheQueue by clicking <a href="${verificationUrl}">here</a>.</p>`;

    await this.sendMail(email, "Verify your email for TheQueue", text, html);
  }

  async sendPasswordReset(email: string, rawToken: string): Promise<void> {
    const resetUrl = `${this.configService.get<string>("NEXT_PUBLIC_WEB_URL")}/reset-password?token=${rawToken}`;

    const text = `You requested a password reset for TheQueue. Reset your password here: ${resetUrl}\nIf you did not request this, please ignore this email.`;
    const html = `<p>You requested a password reset for TheQueue. Reset your password <a href="${resetUrl}">here</a>.</p><p>If you did not request this, please ignore this email.</p>`;

    await this.sendMail(email, "Password Reset Request - TheQueue", text, html);
  }

  async sendAdminInvitation(
    email: string,
    rawToken: string,
    role: string,
  ): Promise<void> {
    const inviteUrl = `${this.configService.get<string>("NEXT_PUBLIC_WEB_URL")}/admin/invite?token=${rawToken}`;

    const text = `You have been invited to join TheQueue as a ${role}. Accept your invitation here: ${inviteUrl}`;
    const html = `<p>You have been invited to join TheQueue as a <strong>${role}</strong>. Accept your invitation <a href="${inviteUrl}">here</a>.</p>`;

    await this.sendMail(email, "Admin Invitation - TheQueue", text, html);
  }

  async sendNotice(email: string, subject: string, message: string, linkPath: string, linkLabel: string): Promise<void> {
    const url = `${this.configService.get<string>("NEXT_PUBLIC_WEB_URL")}${linkPath}`;
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const text = `${message}\n\n${linkLabel}: ${url}\n\nYou get this because you follow this host on TheQueue. Turn off email alerts on their station page.`;
    const html = `<p>${esc(message)}</p><p><a href="${url}">${esc(linkLabel)}</a></p><p style="color:#71717a;font-size:12px">You get this because you follow this host on TheQueue. Turn off email alerts on their station page.</p>`;
    await this.sendMail(email, subject, text, html);
  }

  private async sendMail(
    to: string,
    subject: string,
    text: string,
    html: string,
  ): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to,
        subject,
        text,
        html,
      });
      this.logger.log(`Email sent to ${to} (Subject: ${subject})`);
    } catch (error) {
      this.logger.error(
        `Failed to send email to ${to} (Subject: ${subject})`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new Error(`Failed to deliver email: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  }
}

@Injectable()
export class InMemoryMailDeliveryService implements MailDeliveryService {
  private readonly logger = new Logger(InMemoryMailDeliveryService.name);
  public sentEmails: Array<{
    to: string;
    subject: string;
    token: string;
  }> = [];

  async sendEmailVerification(email: string, rawToken: string): Promise<void> {
    this.sentEmails.push({
      to: email,
      subject: "Verify your email for TheQueue",
      token: rawToken,
    });
    this.logger.debug(`[MOCK EMAIL] Verification email sent to ${email}`);
  }

  async sendPasswordReset(email: string, rawToken: string): Promise<void> {
    this.sentEmails.push({
      to: email,
      subject: "Password Reset Request - TheQueue",
      token: rawToken,
    });
    this.logger.debug(`[MOCK EMAIL] Password reset email sent to ${email}`);
  }

  async sendAdminInvitation(
    email: string,
    rawToken: string,
    role: string,
  ): Promise<void> {
    this.sentEmails.push({
      to: email,
      subject: "Admin Invitation - TheQueue",
      token: rawToken,
    });
    this.logger.debug(
      `[MOCK EMAIL] Admin invitation (${role}) sent to ${email}`,
    );
  }

  async sendNotice(email: string, subject: string, _message: string, linkPath: string): Promise<void> {
    this.sentEmails.push({ to: email, subject, token: linkPath });
    this.logger.debug(`[MOCK EMAIL] Notice "${subject}" sent to ${email}`);
  }

  clear() {
    this.sentEmails = [];
  }
}
