const { spawn } = require('child_process');
const path = require('path');

const electronExe = require('electron');
const env = { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' };

const child = spawn(electronExe, [path.join(__dirname, '..')], {
  stdio: 'inherit',
  env,
});

child.on('exit', (code) => process.exit(code || 0));
