import { useEffect } from "react";

// ከ keyboard በላይ እንዲቆይ፦ የሚታየውን ትክክለኛ ከፍታ (visualViewport)
// ወደ CSS ተለዋዋጭ `--app-height` ይጽፋል። keyboard ሲከፈት/ሲዘጋ ይታደሳል።
export function useViewportHeight(): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = document.documentElement;

    const update = () => {
      const height = viewport ? viewport.height : window.innerHeight;
      root.style.setProperty("--app-height", `${Math.round(height)}px`);
      // iOS: keyboard ሲከፈት ገጹ ወደ ላይ እንዳይንሸራተት
      if (viewport && viewport.offsetTop > 0) window.scrollTo(0, 0);
    };

    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);

    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      root.style.removeProperty("--app-height");
    };
  }, []);
}
