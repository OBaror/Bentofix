import { Separator } from "@/components/ui/separator";

const logoSimple = new URL("../../../Image maquette/image logo simple.png", import.meta.url).href;

export function Footer() {
  return (
    <footer className="border-t border-primary/15 bg-background/70 px-6 py-12 backdrop-blur-sm print:hidden">
      <div className="max-w-6xl mx-auto">
        <Separator className="mb-10 border-primary/20" />
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <img src={logoSimple} alt="BentoFix" className="h-9 w-9 object-contain rounded-md shadow-sm ring-1 ring-primary/10 bg-background/40" />
            <span className="text-foreground font-semibold tracking-tight">BentoFix</span>
          </div>

          <div className="flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#" className="hover:text-foreground transition-colors">Mentions légales</a>
            <a href="#" className="hover:text-foreground transition-colors">Confidentialité</a>
            <a href="#" className="hover:text-foreground transition-colors">CGU</a>
            <a href="/rendu-projet" className="hover:text-foreground transition-colors opacity-80">Rendu (édition)</a>
          </div>

          <p className="text-xs text-muted-foreground/80">
            © {new Date().getFullYear()} BentoFix. Tous droits reserves.
          </p>
        </div>
      </div>
    </footer>
  );
}
