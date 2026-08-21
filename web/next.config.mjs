const nextConfig = {
  reactStrictMode: true,
  /* Next 16 otherwise drops its own CLAUDE.md / AGENTS.md in here, which would
     shadow the project instructions at the repository root. */
  agentRules: false,
};

export default nextConfig;
