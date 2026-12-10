import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, '../..'),
  transpilePackages: [
    '@har2flow/har-core',
    '@har2flow/chain-solver',
    '@har2flow/schema-inferrer',
    '@har2flow/emitters',
  ],
};

export default nextConfig;
