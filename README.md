# BentoFix

## Comptes de test

Mot de passe commun: `BentoDemo2026!`

- Propriétaire: `demo-proprio@bentofix.com`
- Locataire: `demo-locataire@bentofix.com`
- Prestataire: `demo-prestataire@bentofix.com`
- Admin (optionnel, si créé en base): `demo-admin@bentofix.com`

## Donnees vitrine (demo)

La migration `supabase/migrations/20260323233000_seed_demo_showcase_data.sql` ajoute un scenario complet:

- 1 propriété: `Residence Panorama` (code invitation `BTX246`)
- 3 tickets liés au meme logement:
	- `Fuite sous evier cuisine` (urgence, `en_cours`)
	- `Ascenseur en panne au 3e etage` (`assigne`)
	- `Wifi local technique instable` (`ouvert`)
- Messages de chat ticket (locataire/proprietaire/prestataire)
- Messages support admin
- 1 signalement locataire (module malus)
- 1 reservation premium (salle de sport)

## Ce que tu vois par compte

- Locataire: residence, ses tickets, chat, reservation, suivi des statuts.
- Proprietaire: tickets ouverts + interventions, assignation prestataire, code invitation.
- Prestataire: interventions assignees, badge Nouveau, chat multi-role.
- Admin: KPIs, alertes support, tickets recents et messages support.

## Appliquer les migrations

- Local: `supabase db reset` (reconstruit schema + seeds)
- Ou appliquer uniquement les nouvelles migrations depuis le SQL editor Supabase.

## Bootstrap des 10 comptes prestataires (auth.users)

Pour automatiser la creation des 10 comptes prestataires:

1. Definir ces variables d'environnement:
	- `SUPABASE_URL` (ou `VITE_SUPABASE_URL`)
	- `SUPABASE_SERVICE_ROLE_KEY` (ou `VITE_SUPABASE_SERVICE_ROLE_KEY`)
	- Optionnel: `PROVIDER_TEST_PASSWORD` (defaut: `BentoFix2026!`)
2. Lancer:
	- `npm run seed:providers:auth`

Mode tout-en-un (recommande): cree les users auth + upsert `profiles` + upsert `provider_services`.

- `npm run seed:providers:all`

Mode verification sans creation reelle:

- `npm run seed:providers:auth -- --dry-run`
- `npm run seed:providers:all -- --dry-run`
