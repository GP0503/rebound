export interface Env {
  DB: D1Database;
  PHOTOS: KVNamespace;
  ALLOWED_EMAIL_DOMAINS: string;
  ENVIRONMENT: string;
  JWT_SECRET?: string;
  RESEND_API_KEY?: string;
  // Second email provider. If this is set, we send through Brevo instead.
  BREVO_API_KEY?: string;
  EMAIL_FROM?: string;
  // Extra browser origins allowed to call the API, comma separated.
  APP_ORIGINS?: string;
  // Moderator token for the small /admin area. When it is missing, /admin is off.
  ADMIN_TOKEN?: string;
}
