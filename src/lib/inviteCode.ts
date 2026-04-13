/**
 * Utilitaire pour gestion des codes d'invitation de propriété
 */

/**
 * Génère un code d'invitation aléatoire : 8 caractères alphanumérique en majuscule
 * Format: XXXXXXXX (ex: A1B2C3D4)
 */
export function generateInviteCode(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < 8; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Valide le format d'un code d'invitation
 */
export function validateInviteCode(code: string): boolean {
  const pattern = /^[A-Z0-9]{8}$/;
  return pattern.test(code);
}

/**
 * Normalise un code : convert en majuscule et supprime les espaces
 */
export function normalizeInviteCode(code: string): string {
  return code.trim().toUpperCase();
}
