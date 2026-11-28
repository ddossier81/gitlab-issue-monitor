// PM2 process definition for production. Secrets are loaded from .env.
module.exports = {
  apps: [
    {
      name: 'issue-radar',
      script: './src/server.js',
      node_args: '--env-file-if-exists=.env',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3000
      }
    }
  ]
}
