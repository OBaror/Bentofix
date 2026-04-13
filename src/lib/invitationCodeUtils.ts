/**
 * Génère un code d'invitation alphanumériquealéatoire de 6 caractères
 */
export function generateInvitationCode(length: number = 6): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < length; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Copie le texte dans le presse-papiers et affiche un message de confirmation
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.error("Erreur lors de la copie:", err);
    return false;
  }
}
