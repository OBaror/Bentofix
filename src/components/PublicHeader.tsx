import { ArrowLeft, LogIn, ArrowRight } from "lucide-react";
import { useNavigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/useAuth";

const logoSimple = new URL("../../Image maquette/image logo simple.png", import.meta.url).href;
const logoTitle = new URL("../../Image maquette/image logo titre.png", import.meta.url).href;

export function PublicHeader() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const isGuest = !user;
  const isHome = location.pathname === "/";
  const isAuth = location.pathname === "/auth";

  const headerClass = isGuest
    ? "fixed top-0 left-0 right-0 z-50 w-full border-b border-primary/25 bg-background/90 backdrop-blur-xl"
    : "sticky top-0 z-50 w-full border-b border-primary/25 bg-background/80 backdrop-blur-xl";

  return (
    <>
      <header className={headerClass}>
      <div className="max-w-7xl mx-auto flex h-14 items-center justify-between px-4 md:px-6">
        <button
          onClick={() => navigate("/")}
          className="flex items-center gap-3 hover:scale-105 transition-transform"
          aria-label="Aller à l'accueil"
        >
          {location.pathname === "/profile" ? (
            <>
              <img src={logoTitle} alt="BentoFix" className="hidden sm:block h-10 object-contain rounded-md shadow-sm ring-1 ring-primary/20 bg-background/50" />
              <img src={logoSimple} alt="BentoFix" className="sm:hidden h-10 w-10 object-contain rounded-md shadow-sm ring-1 ring-primary/20 bg-background/50" />
            </>
          ) : (
            <img src={logoSimple} alt="BentoFix" className="h-10 w-10 md:h-12 md:w-12 object-contain rounded-lg shadow-sm ring-1 ring-primary/20 bg-background/50" />
          )}
        </button>

        {isHome && (
          <nav className="hidden md:flex items-center gap-1 rounded-xl border border-primary/15 bg-background/70 px-1 py-1">
            <a
              href="#features"
              className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground"
            >
              Features
            </a>
            <a
              href="#pricing"
              className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground"
            >
              Pricing
            </a>
          </nav>
        )}

        <div className="flex items-center gap-2">
          {isAuth && (
            <Button variant="ghost" size="sm" onClick={() => navigate("/")} className="gap-2 text-muted-foreground hover:text-foreground hover:bg-primary/10 rounded-xl">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Accueil</span>
            </Button>
          )}
          {isHome && (
            <>
              {!user ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => navigate("/auth")} className="gap-2 text-muted-foreground hover:text-foreground hover:bg-primary/10 rounded-xl">
                    <LogIn className="h-4 w-4" />
                    <span className="hidden sm:inline">Connexion</span>
                  </Button>
                  <Button size="sm" onClick={() => navigate("/auth?mode=signup")} className="gap-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
                    Commencer
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={() => navigate("/dashboard")} className="gap-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
                  Mon espace
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      </header>
      {isGuest ? <div aria-hidden className="h-14" /> : null}
    </>
  );
}
