#!/bin/bash
# Script to execute migration on Supabase
# Usage: bash execute_migration.sh

export SUPABASE_ACCESS_TOKEN="sbp_b53b90da24d53ec1a75ad99d9d23ba9933813f5a"
export PROJECT_REF="uvdyqwobemscgfigpkwe"

echo "Exécution de la migration pour ajouter la colonne units à properties..."
echo ""
echo "Requête SQL à exécuter:"
echo "======================="
cat > /tmp/migration.sql << 'EOF'
ALTER TABLE public.properties
ADD COLUMN IF NOT EXISTS units INTEGER DEFAULT 1;
EOF

cat /tmp/migration.sql
echo ""
echo "======================="
echo ""
echo "Option 1: Via SQL Editor du Dashboard Supabase"
echo "1. Allez à https://supabase.com/dashboard"
echo "2. Sélectionnez le projet BentoFix (uvdyqwobemscgfigpkwe)"
echo "3. Allez à SQL Editor"
echo "4. Créez une nouvelle requête"
echo "5. Copiez-collez la requête SQL ci-dessus"
echo "6. Cliquez sur 'Run' ou 'Exécuter'"
echo ""
echo "Option 2: Via CLI (dans le répertoire du projet)"
echo "npx supabase db push --linked"
echo ""
