import path from 'path';

const distDir = process.env.NEXT_DIST_DIR || '.next';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createWatchIgnoredRegex(activeDistDir) {
  const projectRoot = path.resolve(process.cwd()).replace(/\\/g, '/').replace(/\/+$/, '');
  const escapedRoot = escapeRegExp(projectRoot);
  const driveMatch = projectRoot.match(/^([a-z]:)\//i);

  const normalizedDistDir = activeDistDir
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '');

  const ignoredSegments = [
    'node_modules(?:_old)?',
    '\\.git',
    '\\.next(?:_[^/]+)?',
    'System Volume Information',
    '\\$RECYCLE\\.BIN',
    'found\\.[^/]+',
    'Recovery',
    'pagefile\\.sys',
    'hiberfil\\.sys',
    'swapfile\\.sys',
    'DumpStack\\.log\\.tmp',
  ];

  if (normalizedDistDir && !normalizedDistDir.startsWith('.next')) {
    ignoredSegments.push(escapeRegExp(normalizedDistDir));
  }

  let pattern = `(?:^|\\/)(?:${ignoredSegments.join('|')})(?:$|\\/)`;

  if (driveMatch) {
    const drivePrefix = escapeRegExp(driveMatch[1]);
    // Ignore drive-root and sibling paths outside the project root to prevent Watchpack EINVAL scans on Windows.
    pattern += `|^(?!${escapedRoot}(?:$|\\/))${drivePrefix}\\/`;
  }

  return new RegExp(pattern, 'i');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir,
  eslint: {
    // Warning: This allows production builds to successfully complete even if
    // your project has ESLint errors.
    ignoreDuringBuilds: true,
  },
  onDemandEntries: {
    // Keep compiled routes/chunks in memory longer in dev to prevent chunk disposal 404s and missing module errors.
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 10,
  },
  webpack: (config, { dev }) => {
    if (dev) {
      // Keep webpack cache in memory in dev to avoid Windows filesystem pack-cache locks/corruption
      // while preserving incremental chunk/module state across hot reloads.
      config.cache = { type: 'memory' };
      config.watchOptions = {
        ...config.watchOptions,
        aggregateTimeout: 300,
        ignored: createWatchIgnoredRegex(distDir),
      };
    }
    return config;
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
};

export default nextConfig;
