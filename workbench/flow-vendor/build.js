'use strict';

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = __dirname;
const output = path.resolve(root, '..', 'vendor');
const x6Package = require('@antv/x6/package.json');
const x6 = path.dirname(require.resolve('@antv/x6/package.json'));

fs.mkdirSync(output, { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(root, 'x6-entry.js')],
  outfile: path.join(output, 'x6.bundle.js'),
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome90'],
  legalComments: 'inline',
  banner: { js: '/* AntV X6 ' + x6Package.version + ' and its dependencies; MIT licenses. See THIRD_PARTY_LICENSES.txt. */' },
});
fs.copyFileSync(path.join(x6, 'dist', 'index.css'), path.join(output, 'x6.css'));
const licenses = ['@antv/x6', '@antv/x6-common', '@antv/x6-geometry', 'lodash-es', 'utility-types'].map(function (name) {
  const directory = path.dirname(require.resolve(name + '/package.json'));
  return name + '\n' + '='.repeat(name.length) + '\n\n' + fs.readFileSync(path.join(directory, 'LICENSE'), 'utf8');
});
fs.writeFileSync(path.join(output, 'THIRD_PARTY_LICENSES.txt'), licenses.join('\n\n'), 'utf8');
console.log('已生成离线 X6 脚本、样式和许可证。');
