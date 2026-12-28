import path from "node:path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Next.js writes the values of NEXT_PUBLIC_ variables into the files for the browser
const publicSecrets = Object.keys(process.env).filter(
  (name) =>
    name.startsWith("NEXT_PUBLIC_") &&
    /(^|_)SK(_|$)|PRIVATE|SECRET|JWT|PASSWORD|KEY_STRING/i.test(name)
);
if (publicSecrets.length > 0)
  throw new Error(
    `These settings would be visible to everybody, rename or remove them: ${publicSecrets.join(", ")}`
  );

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "5mb",
    },
  },
  serverExternalPackages: ["o1js"],
  // Without this line the routes in src/pages/api load the package itself, which always throws there
  transpilePackages: ["server-only"],
  turbopack: {
    resolveAlias: {
      o1js: "./node_modules/o1js/dist/web/index.js",
    },
  },
  images: {
    remotePatterns: [
      // images of other hosts are not resized by the server, see canOptimizeImage()
      {
        protocol: "https",
        hostname: "arweave.net",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.arweave.net",
        port: "",
        pathname: "/**",
      },
    ],
  },
  reactStrictMode: true,
  headers: async () => {
    return [
      {
        // the REST API can be called from any site, it needs a key and has no cookies
        source: "/api/:path*",
        headers: [
          {
            key: "Access-Control-Allow-Origin",
            value: "*",
          },
          {
            key: "Access-Control-Allow-Methods",
            value: "*",
          },
          {
            key: "Access-Control-Allow-Headers",
            value: "*",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin",
          },
          {
            key: "Cross-Origin-Embedder-Policy",
            value: "credentialless",
          },
          {
            key: "Cross-Origin-Resource-Policy",
            value: "cross-origin",
          },
        ],
      },
    ];
  },

  webpack(config, { buildId, dev, isServer, defaultLoaders, webpack }) {
    if (isServer === false) {
      config.resolve.alias = {
        ...config.resolve.alias,
        o1js: path.resolve(__dirname, "node_modules/o1js/dist/web/index.js"),
      };
      //config.optimization.minimizer = [];
    } else {
      config.externals.push("o1js"); // https://nextjs.org/docs/app/api-reference/next-config-js/serverExternalPackages
    }
    return config;
  },
};

export default nextConfig;
