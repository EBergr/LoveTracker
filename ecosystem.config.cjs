module.exports = {
  apps: [
    {
      name: 'lovetracker',
      script: 'server.js',
      node_args: '--disable-warning=ExperimentalWarning',
      env: {
        PORT: 3007,
        HOST: '127.0.0.1', // hinter HTTPS-Proxy; zum direkten Testen '0.0.0.0'
        DATA_DIR: '/opt/lovetracker/data',
        // ORIGIN: 'https://log.example.com', // nur wenn Proxy Host nicht durchreicht
      },
      max_memory_restart: '200M',
    },
  ],
};
