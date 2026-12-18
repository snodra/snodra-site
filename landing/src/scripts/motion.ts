const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Sticky header: blur and border once the page moves. */
const header = document.getElementById("site-header");
const navShell = document.getElementById("nav-shell");
const onScroll = () => {
  const scrolled = window.scrollY > 12;
  header?.classList.toggle("backdrop-blur-xl", scrolled);
  header?.classList.toggle("bg-ink/70", scrolled);
  header?.classList.toggle("border-b", scrolled);
  header?.classList.toggle("border-line", scrolled);
  navShell?.classList.toggle("bg-panel/70", scrolled);
  navShell?.classList.toggle("border-line", scrolled);
  };
onScroll();
window.addEventListener("scroll", onScroll, { passive: true });

/* Mobile menu. */
const menuToggle = document.getElementById("menu-toggle");
const mobileMenu = document.getElementById("mobile-menu");
menuToggle?.addEventListener("click", () => {
  const open = mobileMenu?.classList.toggle("hidden") === false;
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  menuToggle.innerHTML = open
    ? '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
    : '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h16"/></svg>';
});
mobileMenu?.querySelectorAll("a").forEach((link) =>
  link.addEventListener("click", () => {
    mobileMenu.classList.add("hidden");
    menuToggle?.setAttribute("aria-expanded", "false");
  }),
);

/* Scroll reveals. Elements opt in with data-reveal. */
const revealItems = document.querySelectorAll<HTMLElement>("[data-reveal]");
if (reduceMotion) {
  revealItems.forEach((item) => item.classList.add("is-visible"));
} else {
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        el.classList.add("is-visible");
        revealObserver.unobserve(el);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
  );
  revealItems.forEach((item) => revealObserver.observe(item));
}

/* Code tabs. */
document.querySelectorAll<HTMLElement>("[data-tabs]").forEach((group) => {
  const tabs = group.querySelectorAll<HTMLButtonElement>("[data-tab]");
  const panels = group.querySelectorAll<HTMLElement>("[data-panel]");
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const name = tab.dataset.tab;
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
      panels.forEach((panel) => panel.classList.toggle("hidden", panel.dataset.panel !== name));
    });
  });
});

/* Copy buttons. */
document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) => {
  button.addEventListener("click", async () => {
    const target = button.dataset.copy;
    const block = target ? document.getElementById(target) : button.closest("[data-copy-source]");
    const text = block?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(text.replace(/\n{3,}/g, "\n\n").trim());
      const original = button.textContent;
      button.textContent = "Copied";
      window.setTimeout(() => {
        button.textContent = original;
      }, 1600);
    } catch {
      /* clipboard unavailable */
    }
  });
});
