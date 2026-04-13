import { motion, AnimatePresence } from "framer-motion";
import { User, Home, RefreshCw, Wrench } from "lucide-react";
import { useRole } from "@/lib/useRole";

export default function RoleSwitcher() {
  const { selectedRole, setSelectedRole, availableRoles, canSwitchRole } = useRole();

  if (!canSwitchRole) return null;

  const roleLabels = {
    locataire: "Locataire",
    proprietaire: "Propriétaire",
    provider: "Prestataire",
  } as const;
  const roleIcons = {
    locataire: User,
    proprietaire: Home,
    provider: Wrench,
  } as const;
  const roleColors = {
    locataire: "bg-blue-600 hover:bg-blue-700",
    proprietaire: "bg-emerald-600 hover:bg-emerald-700",
    provider: "bg-amber-600 hover:bg-amber-700",
  } as const;
  const nextRole = availableRoles[(availableRoles.indexOf(selectedRole) + 1) % availableRoles.length];
  const CurrentIcon = roleIcons[selectedRole];
  const buttonBg = roleColors[nextRole];

  function handleSwitch() {
    setSelectedRole(nextRole);
  }

  return (
    <div className="w-full bg-white border-b border-gray-200 shadow-sm px-4 py-2 flex items-center justify-between">
      {/* Left — current space */}
      <AnimatePresence mode="wait">
        <motion.div
          key={selectedRole}
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.22 }}
          className="flex items-center gap-2 text-gray-700 font-medium text-sm"
        >
          <CurrentIcon className="w-4 h-4 text-gray-500 shrink-0" />
          <span>
            📍 Espace Actuel :{" "}
            <span className="font-semibold text-gray-900">{roleLabels[selectedRole]}</span>
          </span>
        </motion.div>
      </AnimatePresence>

      {/* Right — switch button */}
      <motion.button
        onClick={handleSwitch}
        whileTap={{ scale: 0.95 }}
        whileHover={{ scale: 1.03 }}
        transition={{ type: "spring", stiffness: 400, damping: 20 }}
        className={`flex items-center gap-2 ${buttonBg} text-white px-4 py-2 rounded-full text-sm font-semibold transition-colors duration-200 shadow-md`}
      >
        <RefreshCw className="w-4 h-4" />
        🔄 Passer en mode {roleLabels[nextRole].toUpperCase()}
      </motion.button>
    </div>
  );
}
