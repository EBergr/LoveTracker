module.exports = {
  apps: [
    {
      name: 'ourlog',
      script: 'server.js',
      node_args: '--disable-warning=ExperimentalWarning',
      env: {
        PORT: 3007,
        HOST: '0.0.0.0',
        // DATA_DIR: '/opt/ourlog/data',
      },
      max_memory_restart: '200M',
    },
  ],
};
