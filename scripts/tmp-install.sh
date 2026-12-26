npm install --include=dev --no-audit --no-fund 2>&1 | tail -15
ls node_modules | wc -l
ls node_modules/@fortawesome/fontawesome-free/webfonts node_modules/jsdom/package.json