import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { AlertCircle, CheckCircle, Loader, Plus, Upload } from 'lucide-react';

interface TicketFormData {
  title: string;
  description: string;
  category: 'plomberie' | 'electricite' | 'serrurerie' | 'peinture' | 'chauffage' | 'autre';
  propertyId: string;
  isEmergency: boolean;
  photoUrl?: string;
}

interface Property {
  id: string;
  title: string;
  address: string;
}

/**
 * Tenant Ticket Creation Component
 * 
 * This component:
 * 1. Allows tenants to create and open a ticket
 * 2. Automatically updates status to 'ouvert'
 * 3. Immediately enables provider search (gatekeeper unlocked)
 * 4. Records the ticket in history
 * 5. Notifies owner about new ticket
 */
export function CreateTicketForm() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { toast } = useToast();
  
  const [formData, setFormData] = useState<TicketFormData>({
    title: '',
    description: '',
    category: 'autre',
    propertyId: '',
    isEmergency: false,
  });

  const [properties, setProperties] = useState<Property[]>([]);
  const [isLoadingProperties, setIsLoadingProperties] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [createdTicketId, setCreatedTicketId] = useState<string | null>(null);

  // Fetch user's properties
  const loadProperties = async () => {
    if (!profile?.id) return;

    try {
      const { data, error } = await supabase
        .from('properties')
        .select('id, title, address')
        .eq('owner_id', profile.id)
        .order('title');

      if (error) {
        console.error('Error loading properties:', error);
        toast({
          title: 'Erreur',
          description: 'Impossible de charger vos biens immobiliers',
          variant: 'destructive',
        });
      } else {
        setProperties(data || []);
        if (data?.length === 1) {
          setFormData((prev) => ({ ...prev, propertyId: data[0].id }));
        }
      }
    } catch (err) {
      console.error('Unexpected error:', err);
    } finally {
      setIsLoadingProperties(false);
    }
  };

  // Handle photo upload
  const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !user) return;

    // Validate file
    if (!file.type.startsWith('image/')) {
      toast({
        title: 'Erreur',
        description: 'Veuillez sélectionner une image',
        variant: 'destructive',
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: 'Erreur',
        description: 'La taille max est 5MB',
        variant: 'destructive',
      });
      return;
    }

    setIsUploadingPhoto(true);
    try {
      const fileExtension = file.name.split('.').pop();
      const fileName = `ticket-${Date.now()}.${fileExtension}`;

      // Upload to storage
      const { data, error } = await supabase.storage
        .from('ticket-photos')
        .upload(`${user.id}/${fileName}`, file, {
          onUploadProgress: (progress) => {
            const percent = (progress.loaded / progress.total) * 100;
            setUploadProgress(Math.round(percent));
          },
        });

      if (error) {
        throw error;
      }

      // Get public URL
      const { data: publicUrl } = supabase.storage
        .from('ticket-photos')
        .getPublicUrl(`${user.id}/${fileName}`);

      setFormData((prev) => ({
        ...prev,
        photoUrl: publicUrl.publicUrl,
      }));

      toast({
        title: 'Succès',
        description: 'Photo uploadée avec succès',
      });
    } catch (err) {
      console.error('Error uploading photo:', err);
      toast({
        title: 'Erreur',
        description: 'Erreur lors de l\'upload de la photo',
        variant: 'destructive',
      });
    } finally {
      setIsUploadingPhoto(false);
      setUploadProgress(0);
    }
  };

  // Submit form and create ticket
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user || !profile?.id) {
      toast({
        title: 'Erreur',
        description: 'Vous devez être connecté',
        variant: 'destructive',
      });
      return;
    }

    // Validate required fields
    if (!formData.title.trim()) {
      toast({
        title: 'Erreur',
        description: 'Le titre est requis',
        variant: 'destructive',
      });
      return;
    }

    if (!formData.propertyId) {
      toast({
        title: 'Erreur',
        description: 'Veuillez sélectionner un bien immobilier',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      // Use RPC to create ticket and open it (status = 'ouvert')
      const { data, error } = await supabase.rpc(
        'tenant_create_and_open_ticket',
        {
          p_title: formData.title,
          p_description: formData.description,
          p_category: formData.category,
          p_property_id: formData.propertyId,
          p_is_emergency: formData.isEmergency,
          p_photo_url: formData.photoUrl || null,
        }
      );

      if (error) {
        console.error('Error creating ticket:', error);
        throw error;
      }

      if (data?.ticket_id) {
        setCreatedTicketId(data.ticket_id);
        setShowSuccess(true);

        toast({
          title: '✅ Ticket Créé',
          description: 'Votre problème a été signalé et est maintenant ouvert.',
        });

        // Redirect after 2 seconds
        setTimeout(() => {
          navigate(`/tickets/${data.ticket_id}`);
        }, 2000);
      }
    } catch (err) {
      console.error('Error:', err);
      toast({
        title: 'Erreur',
        description: 'Impossible de créer le ticket. Veuillez réessayer.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Load properties on mount
  if (isLoadingProperties) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (showSuccess && createdTicketId) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="space-y-4 text-center">
          <div className="flex justify-center">
            <CheckCircle className="w-16 h-16 text-green-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-900">Ticket Créé avec Succès! 🎉</h2>
          <p className="text-gray-600 max-w-md">
            Votre demande a été enregistrée avec le statut <strong>Ouvert</strong>.
          </p>

          {/* Next Steps */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mt-6">
            <h3 className="font-semibold text-blue-900 mb-3">Prochaines étapes</h3>
            <div className="space-y-2 text-sm text-blue-800">
              <p>✅ <strong>Ticket ouvert</strong> - Le propriétaire a été notifié</p>
              <p>📱 Vous pouvez maintenant accéder à la <strong>Marketplace</strong></p>
              <p>🔍 Recherchez et réservez un prestataire</p>
              <p>💰 Le propriétaire validera le budget si nécessaire</p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-3 justify-center mt-8 flex-wrap">
            <button
              onClick={() => navigate(`/tickets/${createdTicketId}`)}
              className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium"
            >
              Voir Ticket
            </button>
            <button
              onClick={() => navigate('/marketplace')}
              className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium"
            >
              Accéder à la Marketplace
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto p-6">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-2">
          <Plus className="w-8 h-8" />
          Signaler un Problème
        </h1>
        <p className="text-gray-600 mt-2">
          Décrivez le problème que vous avez rencontré. Une fois ouvert, vous pourrez rechercher
          un prestataire.
        </p>
      </div>

      {/* Error Alert */}
      {!properties.length && (
        <div className="mb-6 flex gap-3 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
          <AlertCircle className="w-5 h-5 text-yellow-600 flex-shrink-0" />
          <div>
            <h3 className="font-semibold text-yellow-900">Aucun bien immobilier</h3>
            <p className="text-sm text-yellow-800">
              Vous devez d'abord créer un bien immobilier
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 bg-white p-6 rounded-lg border">
        {/* Title Field */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Titre du problème <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            value={formData.title}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, title: e.target.value }))
            }
            placeholder="Ex: Fuite d'eau dans la cuisine"
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            disabled={isSubmitting}
          />
        </div>

        {/* Description Field */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Description
          </label>
          <textarea
            value={formData.description}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, description: e.target.value }))
            }
            placeholder="Décrivez le problème en détail (localisation, ce qui s'est passé, etc.)"
            rows={4}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
            disabled={isSubmitting}
          />
        </div>

        {/* Category Field */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Catégorie <span className="text-red-600">*</span>
          </label>
          <select
            value={formData.category}
            onChange={(e) =>
              setFormData((prev) => ({
                ...prev,
                category: e.target.value as TicketFormData['category'],
              }))
            }
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            disabled={isSubmitting}
          >
            <option value="autre">-- Sélectionnez une catégorie --</option>
            <option value="plomberie">🚰 Plomberie</option>
            <option value="electricite">⚡ Électricité</option>
            <option value="serrurerie">🔐 Serrurerie</option>
            <option value="peinture">🎨 Peinture</option>
            <option value="chauffage">🔥 Chauffage</option>
            <option value="autre">🔧 Autre</option>
          </select>
        </div>

        {/* Property Field */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Bien immobilier <span className="text-red-600">*</span>
          </label>
          <select
            value={formData.propertyId}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, propertyId: e.target.value }))
            }
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            disabled={isSubmitting || !properties.length}
          >
            <option value="">-- Sélectionnez un bien --</option>
            {properties.map((prop) => (
              <option key={prop.id} value={prop.id}>
                {prop.title} ({prop.address})
              </option>
            ))}
          </select>
        </div>

        {/* Emergency Checkbox */}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={formData.isEmergency}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, isEmergency: e.target.checked }))
            }
            disabled={isSubmitting}
            className="w-4 h-4 text-red-600 rounded"
          />
          <span className="text-sm font-medium text-gray-700">
            🚨 C'est une urgence
          </span>
        </label>

        {/* Photo Upload */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">
            Photo du problème (optionnel)
          </label>
          <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center">
            {formData.photoUrl ? (
              <div className="space-y-3">
                <img
                  src={formData.photoUrl}
                  alt="Ticket"
                  className="w-full h-48 object-cover rounded"
                />
                <button
                  type="button"
                  onClick={() =>
                    setFormData((prev) => ({ ...prev, photoUrl: undefined }))
                  }
                  className="text-sm text-red-600 hover:underline"
                  disabled={isSubmitting}
                >
                  Supprimer
                </button>
              </div>
            ) : (
              <label className="cursor-pointer">
                <Upload className="w-8 h-8 text-gray-400 mx-auto mb-2" />
                <p className="text-sm text-gray-600">
                  Cliquez pour télécharger une photo
                </p>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                  disabled={isSubmitting || isUploadingPhoto}
                />
              </label>
            )}
            {isUploadingPhoto && (
              <div className="mt-4">
                <div className="w-full bg-gray-200 rounded-full h-2">
                  <div
                    className="bg-blue-600 h-2 rounded-full transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="text-xs text-gray-600 mt-2">{uploadProgress}%</p>
              </div>
            )}
          </div>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isSubmitting || !properties.length}
          className="w-full py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed font-semibold transition flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader className="w-4 h-4 animate-spin" />
              Création en cours...
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              Créer et Ouvrir le Ticket
            </>
          )}
        </button>

        {/* Info Message */}
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm text-blue-800">
          <strong>💡 Info:</strong> Une fois votre ticket créé et ouvert, vous pourrez
          immédiatement accéder à la marketplace pour rechercher et réserver un prestataire.
        </div>
      </form>
    </div>
  );
}
