import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

type ThemeToggleProps = {
  collapsed?: boolean;
  className?: string;
};

export function ThemeToggle({ collapsed = false, className = "" }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const toggleClassName = `relative h-10 flex items-center gap-3 rounded-xl border border-border/70 bg-background/95 text-muted-foreground shadow-sm hover:bg-accent hover:text-accent-foreground ${
    collapsed ? "w-10 mx-auto justify-center px-0" : "w-full px-3 justify-start"
  } ${className}`;

  return (
    <Button
      variant="ghost"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      className={toggleClassName}
    >
      <Sun className="h-5 w-5 shrink-0 rotate-0 scale-100 transition-transform dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-5 w-5 shrink-0 rotate-90 scale-0 transition-transform dark:rotate-0 dark:scale-100" />
      {!collapsed && <span>Thème</span>}
    </Button>
  );
}
