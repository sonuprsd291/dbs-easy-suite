// Plain module (not "use client") so the server layout gets the actual string.
// Keep in sync with applyTheme() in ./theme.ts.
export const THEME_STORAGE_KEY = "crm-theme";

export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}")||"system";var d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",d?"#0a0f1c":"#f7f8fb");else document.addEventListener("DOMContentLoaded",function(){var n=document.querySelector('meta[name="theme-color"]');if(n)n.setAttribute("content",d?"#0a0f1c":"#f7f8fb");});}catch(e){}})()`;
