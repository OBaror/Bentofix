import { Document, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";
import { supabase } from "@/integrations/supabase/client";

const BILLING_BUCKET = "billing-documents";

const styles = StyleSheet.create({
  page: {
    padding: 32,
    backgroundColor: "#f8fafc",
    color: "#0f172a",
    fontSize: 11,
    fontFamily: "Helvetica",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 24,
    paddingBottom: 18,
    borderBottomWidth: 1,
    borderBottomColor: "#cbd5e1",
  },
  logoWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  logo: {
    width: 120,
    height: 36,
  },
  badge: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: "#dcfce7",
    color: "#166534",
    fontSize: 10,
    fontWeight: 700,
  },
  title: {
    fontSize: 24,
    fontWeight: 700,
    marginBottom: 6,
  },
  subtitle: {
    color: "#475569",
    fontSize: 11,
  },
  grid: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 18,
  },
  panel: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  panelLabel: {
    fontSize: 9,
    color: "#64748b",
    textTransform: "uppercase",
    marginBottom: 6,
  },
  panelValue: {
    fontSize: 12,
    fontWeight: 700,
    marginBottom: 2,
  },
  section: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 700,
    marginBottom: 8,
  },
  sectionText: {
    color: "#334155",
    lineHeight: 1.45,
  },
  table: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    overflow: "hidden",
    marginBottom: 18,
  },
  rowHeader: {
    flexDirection: "row",
    backgroundColor: "#e0f2fe",
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 10,
    fontWeight: 700,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  colWide: {
    flex: 2.2,
  },
  colMid: {
    flex: 1.8,
  },
  colNarrow: {
    flex: 1,
    textAlign: "right",
  },
  totalsWrap: {
    alignSelf: "flex-end",
    width: 240,
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 20,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
    color: "#334155",
  },
  totalFinal: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
    fontSize: 13,
    fontWeight: 700,
  },
  footer: {
    marginTop: "auto",
    paddingTop: 18,
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
  },
  footerLine: {
    fontSize: 9,
    color: "#64748b",
    marginBottom: 3,
  },
});

export type BillingPdfKind = "quote" | "invoice" | "receipt";

export type BillingPdfPayload = {
  kind: BillingPdfKind;
  documentNumber: string;
  issuedAt: string;
  payerLabel: string;
  issuerLabel: string;
  recipientLabel: string;
  propertyLabel: string;
  interventionTitle: string;
  interventionDescription: string;
  amountHt: number;
  tva: number;
  totalTtc: number;
  legalMentions: string[];
  statusLabel: string;
};

function formatEur(value: number) {
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value || 0);
}

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function getTitle(kind: BillingPdfKind) {
  if (kind === "quote") return "Devis";
  if (kind === "receipt") return "Stripe Receipt";
  return "Facture Finale";
}

function getLogoDataUri() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="240" height="72" viewBox="0 0 240 72">
      <rect width="240" height="72" rx="18" fill="#0f172a"/>
      <circle cx="38" cy="36" r="18" fill="#10b981"/>
      <path d="M28 36h20M38 26v20" stroke="#ecfeff" stroke-width="4" stroke-linecap="round"/>
      <text x="70" y="44" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="700" fill="#f8fafc">BentoFix</text>
    </svg>
  `;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function BillingPdfDocument(payload: BillingPdfPayload) {
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <View style={styles.logoWrap}>
              <Image style={styles.logo} src={getLogoDataUri()} />
            </View>
            <Text style={styles.title}>{getTitle(payload.kind)}</Text>
            <Text style={styles.subtitle}>Document financier BentoFix pour intervention de maintenance.</Text>
          </View>
          <Text style={styles.badge}>{payload.statusLabel}</Text>
        </View>

        <View style={styles.grid}>
          <View style={styles.panel}>
            <Text style={styles.panelLabel}>Émetteur</Text>
            <Text style={styles.panelValue}>{payload.issuerLabel}</Text>
            <Text>{payload.documentNumber}</Text>
          </View>
          <View style={styles.panel}>
            <Text style={styles.panelLabel}>Destinataire</Text>
            <Text style={styles.panelValue}>{payload.recipientLabel}</Text>
            <Text>Payeur : {payload.payerLabel}</Text>
          </View>
          <View style={styles.panel}>
            <Text style={styles.panelLabel}>Date</Text>
            <Text style={styles.panelValue}>{formatDate(payload.issuedAt)}</Text>
            <Text>Bien : {payload.propertyLabel}</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Détail de l'intervention</Text>
          <Text style={styles.sectionText}>{payload.interventionTitle}</Text>
          <Text style={styles.sectionText}>{payload.interventionDescription}</Text>
        </View>

        <View style={styles.table}>
          <View style={styles.rowHeader}>
            <Text style={styles.colWide}>Prestation</Text>
            <Text style={styles.colMid}>Base de calcul</Text>
            <Text style={styles.colNarrow}>Montant</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.colWide}>{payload.interventionTitle}</Text>
            <Text style={styles.colMid}>Maintenance planifiée BentoFix</Text>
            <Text style={styles.colNarrow}>{formatEur(payload.amountHt)}</Text>
          </View>
        </View>

        <View style={styles.totalsWrap}>
          <View style={styles.totalRow}>
            <Text>Total HT</Text>
            <Text>{formatEur(payload.amountHt)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text>TVA</Text>
            <Text>{formatEur(payload.tva)}</Text>
          </View>
          <View style={styles.totalFinal}>
            <Text>Total TTC</Text>
            <Text>{formatEur(payload.totalTtc)}</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={styles.sectionTitle}>Mentions légales</Text>
          {payload.legalMentions.map((line) => (
            <Text key={line} style={styles.footerLine}>{line}</Text>
          ))}
        </View>
      </Page>
    </Document>
  );
}

export async function generateBillingPdfBlob(payload: BillingPdfPayload) {
  return pdf(BillingPdfDocument(payload)).toBlob();
}

export async function uploadBillingPdf(filePath: string, blob: Blob) {
  const { error } = await supabase.storage.from(BILLING_BUCKET).upload(filePath, blob, {
    contentType: "application/pdf",
    upsert: true,
  });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage.from(BILLING_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}
