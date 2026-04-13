-- Migration: Ajouter RPC pour mise à jour sécurisée du profil (intégration de propriété/network)
-- Date: 20260323

-- Créer la fonction RPC pour mettre à jour le profil de manière sécurisée
-- Cette fonction ne permet de mettre à jour que property_id et owner_id
CREATE OR REPLACE FUNCTION public.update_profile_integration(
  user_id UUID,
  update_data JSONB
)
RETURNS TABLE (success BOOLEAN, message TEXT) AS $$
DECLARE
  v_auth_user_id UUID;
  v_property_id UUID;
  v_owner_id UUID;
BEGIN
  -- Récupérer l'ID de l'utilisateur connecté
  v_auth_user_id := auth.uid();

  -- Vérifiez que l'utilisateur ne met à jour que son propre profil
  IF v_auth_user_id IS NULL THEN
    RETURN QUERY SELECT false, 'Non authentifié'::TEXT;
    RETURN;
  END IF;

  IF v_auth_user_id != user_id THEN
    RETURN QUERY SELECT false, 'Accès refusé'::TEXT;
    RETURN;
  END IF;

  -- Extraire les valeurs des données d'entrée
  v_property_id := (update_data->>'property_id')::UUID;
  v_owner_id := (update_data->>'owner_id')::UUID;

  -- Mise à jour du profil
  UPDATE public.profiles
  SET
    property_id = COALESCE(v_property_id, property_id),
    owner_id = COALESCE(v_owner_id, owner_id),
    updated_at = now()
  WHERE user_id = v_auth_user_id;

  RETURN QUERY SELECT true, 'Profil mis à jour avec succès'::TEXT;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Accorder les droits d'exécution à tous les utilisateurs authentifiés
GRANT EXECUTE ON FUNCTION public.update_profile_integration(UUID, JSONB) TO authenticated;
