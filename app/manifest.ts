import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LifeOS", short_name: "LifeOS", description: "Your private space for goals and daily life",
    start_url: "/", display: "standalone", background_color: "#090c13", theme_color: "#090c13",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
