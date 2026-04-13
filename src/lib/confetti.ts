let styleMounted = false;

function ensureStyle() {
  if (styleMounted || typeof document === "undefined") return;

  const style = document.createElement("style");
  style.dataset.bentofixConfetti = "true";
  style.textContent = `
    @keyframes bentofix-confetti-fall {
      0% { transform: translate3d(0, -12vh, 0) rotate(0deg); opacity: 1; }
      100% { transform: translate3d(var(--confetti-x, 0), 105vh, 0) rotate(var(--confetti-rotate, 540deg)); opacity: 0; }
    }
  `;
  document.head.appendChild(style);
  styleMounted = true;
}

export function launchConfettiBurst() {
  if (typeof document === "undefined") return;

  ensureStyle();

  const root = document.createElement("div");
  root.style.position = "fixed";
  root.style.inset = "0";
  root.style.pointerEvents = "none";
  root.style.overflow = "hidden";
  root.style.zIndex = "9999";

  const colors = ["#0f766e", "#14b8a6", "#f59e0b", "#ef4444", "#2563eb", "#7c3aed"];
  for (let index = 0; index < 120; index += 1) {
    const particle = document.createElement("span");
    const size = 6 + Math.random() * 8;
    particle.style.position = "absolute";
    particle.style.top = "-10vh";
    particle.style.left = `${Math.random() * 100}%`;
    particle.style.width = `${size}px`;
    particle.style.height = `${size * (0.55 + Math.random() * 0.75)}px`;
    particle.style.borderRadius = Math.random() > 0.5 ? "999px" : "2px";
    particle.style.background = colors[index % colors.length];
    particle.style.opacity = "0.95";
    particle.style.setProperty("--confetti-x", `${(Math.random() - 0.5) * 42}vw`);
    particle.style.setProperty("--confetti-rotate", `${360 + Math.random() * 720}deg`);
    particle.style.animation = `bentofix-confetti-fall ${1.5 + Math.random() * 1.1}s cubic-bezier(.2,.7,.2,1) forwards`;
    particle.style.animationDelay = `${Math.random() * 0.18}s`;
    root.appendChild(particle);
  }

  document.body.appendChild(root);
  window.setTimeout(() => {
    root.remove();
  }, 2600);
}