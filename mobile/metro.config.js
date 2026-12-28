// Metro: подключаем папку репозитория, чтобы приложение брало протокол браслета из ../band.js —
// тот же файл, что работает в веб-кабинете. Один источник правды для протокола E500.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const repoRoot = path.resolve(__dirname, '..');
config.watchFolders = [...(config.watchFolders || []), repoRoot];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
const esc = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
config.resolver.blockList = ['tests', 'tools', 'backend', 'deploy', 'ml', 'node_modules', '.github'].map((d) => new RegExp('^' + esc(path.join(repoRoot, d)) + '\\/.*'));
module.exports = config;
