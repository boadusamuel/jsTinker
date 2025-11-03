const { app, BrowserWindow, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const fsSync = require('fs');
const { spawn } = require('child_process');

let mainWindow;

const userDataPath = app.getPath('userData');

// Ensure directories exist
async function ensureDirectories() {
  const snippetsDir = path.join(userDataPath, 'snippets');
  const packagesDir = path.join(userDataPath, 'node_modules');
  try {
    await fs.mkdir(snippetsDir, { recursive: true });
    await fs.mkdir(packagesDir, { recursive: true });
  } catch (err) {
    console.error('Error creating directories:', err);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#1e1e1e',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false
      // Removed webSecurity: false and allowRunningInsecureContent for better security
      // We'll load Monaco from local files instead
    },
    titleBarStyle: 'default',
    show: false
  });

  mainWindow.loadFile(path.join(__dirname, '../index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // DevTools can be opened manually with Ctrl+Shift+I (or Cmd+Option+I on Mac)
  // mainWindow.webContents.openDevTools();
  
  // Listen for console messages
  mainWindow.webContents.on('console-message', (event, level, message) => {
    console.log(`[${level}] ${message}`);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  await ensureDirectories();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers
ipcMain.handle('get-user-data-path', () => userDataPath);

ipcMain.handle('get-resources-path', () => {
  return process.resourcesPath || app.getAppPath();
});

ipcMain.handle('get-app-path', () => {
  return app.getAppPath();
});

ipcMain.handle('read-file', async (event, filePath) => {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return { success: true, content };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('write-file', async (event, filePath, content) => {
  try {
    await fs.writeFile(filePath, content, 'utf-8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('list-snippets', async () => {
  try {
    const snippetsDir = path.join(userDataPath, 'snippets');
    const files = await fs.readdir(snippetsDir);
    return files.filter(f => f.endsWith('.js') || f.endsWith('.ts'));
  } catch (err) {
    return [];
  }
});

ipcMain.handle('save-snippet', async (event, name, content) => {
  try {
    const snippetsDir = path.join(userDataPath, 'snippets');
    const filePath = path.join(snippetsDir, `${name}.js`);
    await fs.writeFile(filePath, content, 'utf-8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('delete-snippet', async (event, name) => {
  try {
    const snippetsDir = path.join(userDataPath, 'snippets');
    const filePath = path.join(snippetsDir, `${name}.js`);
    await fs.unlink(filePath);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('install-package', async (event, packageName) => {
  return new Promise((resolve) => {
    // Ensure package.json exists
    const packageJsonPath = path.join(userDataPath, 'package.json');
    fs.readFile(packageJsonPath, 'utf-8').catch(async () => {
      // Create default package.json if it doesn't exist
      await fs.writeFile(packageJsonPath, JSON.stringify({
        name: 'jstinker-packages',
        version: '1.0.0',
        description: 'jsTinker installed packages',
        dependencies: {}
      }, null, 2), 'utf-8');
    }).then(() => {
      const npmProcess = spawn('npm', ['install', packageName, '--prefix', userDataPath, '--save', '--no-audit', '--no-fund'], {
        cwd: userDataPath,
        shell: true,
        stdio: ['pipe', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';

      npmProcess.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      npmProcess.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      npmProcess.on('close', (code) => {
        if (code === 0) {
          resolve({ success: true, output: stdout });
        } else {
          resolve({ success: false, error: stderr || stdout });
        }
      });

      npmProcess.on('error', (error) => {
        resolve({ success: false, error: error.message });
      });
    });
  });
});

ipcMain.handle('list-installed-packages', async () => {
  try {
    const packageJsonPath = path.join(userDataPath, 'package.json');
    const content = await fs.readFile(packageJsonPath, 'utf-8');
    const pkg = JSON.parse(content);
    return Object.keys(pkg.dependencies || {});
  } catch (err) {
    return [];
  }
});

ipcMain.handle('show-message-box', async (event, options) => {
  const result = await dialog.showMessageBox(mainWindow, options);
  return result;
});

ipcMain.handle('load-settings', async () => {
  try {
    const settingsPath = path.join(userDataPath, 'settings.json');
    const content = await fs.readFile(settingsPath, 'utf-8');
    return JSON.parse(content);
  } catch (err) {
    // Return default settings
    return {
      general: {
        autoRun: true,
        lineWrap: false,
        vimKeys: false,
        closeBrackets: true,
        matchLines: true,
        scrolling: true,
        confirmClose: true,
        autocomplete: true,
        linting: true,
        hoverInfo: true,
        signatures: true
      },
      build: {
        typescript: true,
        jsx: true,
        optionalChaining: true,
        regexpModifiers: true,
        doExpressions: true,
        pipeline: true,
        recordTuples: true,
        throwExpressions: true,
        asyncGenerators: true
      },
      advanced: {
        expressionResults: true,
        showUndefined: false,
        loopProtection: true
      }
    };
  }
});

ipcMain.handle('save-settings', async (event, settings) => {
  try {
    const settingsPath = path.join(userDataPath, 'settings.json');
    await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

let executionProcesses = new Map();

// Function to find Node.js executable
async function findNodeExecutable() {
  const { exec } = require('child_process');
  const { promisify } = require('util');
  const execAsync = promisify(exec);
  
  return new Promise((resolve) => {
    let resolved = false;
    
    const tryResolve = (nodePath) => {
      if (!resolved) {
        resolved = true;
        resolve(nodePath);
      }
    };
    
    // 1. Check nvm paths first (most common for development)
    const homeDir = process.env.HOME || process.env.USERPROFILE || '';
    if (homeDir) {
      try {
        const nvmDir = path.join(homeDir, '.nvm', 'versions', 'node');
        if (fsSync.existsSync(nvmDir)) {
          const versions = fsSync.readdirSync(nvmDir);
          // Sort versions descending and try the latest
          const sortedVersions = versions.sort((a, b) => {
            return b.localeCompare(a, undefined, { numeric: true });
          });
          
          for (const version of sortedVersions) {
            const nodePath = path.join(nvmDir, version, 'bin', 'node');
            if (fsSync.existsSync(nodePath)) {
              console.log('Found Node.js in nvm:', nodePath);
              tryResolve(nodePath);
              return;
            }
          }
        }
      } catch (e) {
        console.log('Error checking nvm paths:', e.message);
      }
    }
    
    // 2. Try using which/where command
    const command = process.platform === 'win32' ? 'where node' : 'which node';
    execAsync(command)
      .then(({ stdout }) => {
        const nodePath = stdout.trim().split('\n')[0];
        if (nodePath && fsSync.existsSync(nodePath)) {
          console.log('Found Node.js via which/where:', nodePath);
          tryResolve(nodePath);
          return;
        }
        checkCommonPaths();
      })
      .catch(() => {
        checkCommonPaths();
      });
    
    function checkCommonPaths() {
      // 3. Common system paths
      const commonPaths = process.platform === 'win32'
        ? [
            path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'nodejs', 'node.exe'),
            path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'nodejs', 'node.exe'),
            path.join(process.env.APPDATA || '', 'npm', 'node.exe')
          ]
        : [
            '/usr/bin/node',
            '/usr/local/bin/node',
            '/opt/homebrew/bin/node',
            '/snap/bin/node', // Snap packages
          ];
      
      // 4. Check all common paths
      for (const nodePath of commonPaths) {
        if (fsSync.existsSync(nodePath)) {
          console.log('Found Node.js at common path:', nodePath);
          tryResolve(nodePath);
          return;
        }
      }
      
      // 5. Last resort: try 'node' command
      if (!resolved) {
        console.warn('Node.js not found in any checked location, trying "node" command');
        console.warn('This will fail if Node.js is not in PATH. Please install Node.js or ensure it is in your PATH.');
        tryResolve('node');
      }
    }
  });
}

ipcMain.handle('execute-code', async (event, code, userDataPath, magicComments = []) => {
  return new Promise((resolve) => {
    const execId = Date.now().toString();
    const userNodeModulesPath = path.join(userDataPath, 'node_modules').replace(/\\/g, '/');
    
    // Build the script header (before user code)
    const scriptHeader = `// Hybrid environment setup
global.window = global;
global.document = {
  createElement: () => ({
    addEventListener: () => {},
    removeEventListener: () => {},
    appendChild: () => {},
    removeChild: () => {},
    style: {},
    innerHTML: '',
    innerText: '',
    textContent: ''
  }),
  querySelector: () => null,
  querySelectorAll: () => [],
  body: { appendChild: () => {} }
};

// Enhanced console
const __output = [];
const originalConsole = console;
// Helper function to safely stringify values
function safeStringify(value) {
  try {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value === 'function') return value.toString();
    if (typeof value === 'object') {
      return JSON.stringify(value, null, 2);
    }
    return String(value);
  } catch (e) {
    return String(value);
  }
}

global.console = {
  log: (...args) => {
    // Filter out undefined values if that's all that's being logged
    const filteredArgs = args.filter(a => a !== undefined);
    if (filteredArgs.length === 0) {
      // If all args were undefined, skip logging
      return;
    }
    const formatted = filteredArgs.map(a => safeStringify(a)).join(' ');
    __output.push({ type: 'log', args: formatted });
    originalConsole.log(...filteredArgs.length > 0 ? filteredArgs : args);
  },
  error: (...args) => {
    const filteredArgs = args.filter(a => a !== undefined);
    if (filteredArgs.length === 0) return;
    const formatted = filteredArgs.map(a => safeStringify(a)).join(' ');
    __output.push({ type: 'error', args: formatted });
    originalConsole.error(...filteredArgs);
  },
  warn: (...args) => {
    const filteredArgs = args.filter(a => a !== undefined);
    if (filteredArgs.length === 0) return;
    const formatted = filteredArgs.map(a => safeStringify(a)).join(' ');
    __output.push({ type: 'warn', args: formatted });
    originalConsole.warn(...filteredArgs);
  },
  info: (...args) => {
    const filteredArgs = args.filter(a => a !== undefined);
    if (filteredArgs.length === 0) return;
    const formatted = filteredArgs.map(a => safeStringify(a)).join(' ');
    __output.push({ type: 'info', args: formatted });
    originalConsole.info(...filteredArgs);
  }
};

// Setup module resolution for user packages
const Module = require('module');
const originalRequire = Module.prototype.require;
const userNodeModules = '${userNodeModulesPath}';
const nodePath = require('path');

Module.prototype.require = function(id) {
  try {
    return originalRequire.apply(this, arguments);
  } catch (e) {
    // Try user node_modules
    try {
      return originalRequire(nodePath.join(userNodeModules, id));
    } catch (e2) {
      throw e;
    }
  }
};

const __result = { output: [], error: null, value: undefined, magicComments: [] };

try {
  // Execute user code and evaluate magic comments in the same scope
  // Declare __magicResults in a scope accessible to the IIFE
  var __magicResults = [];
  
  const resultValue = (function() {
    // User code runs here
`;

    // Build magic comments evaluation code (must be inside the function scope, AFTER user code)
    const magicCommentsEval = magicComments && magicComments.length > 0 ? magicComments.map(mc => {
      // Don't escape the expression - we want to evaluate it as-is in the same scope
      // Just escape for display/storage purposes
      const escapedExprForDisplay = mc.expression
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"');
      
      // The expression itself is inserted directly (not escaped) so it can access variables in scope
      // Use the outer scope's __magicResults by referencing it directly (closure)
      return `
    // Magic comment evaluation for line ${mc.line}: ${mc.expression}
    try {
      var __magicEval = ${mc.expression};
      // Safely serialize the value
      var __magicSerialized;
      try {
        JSON.stringify(__magicEval); // Test if serializable
        __magicSerialized = __magicEval;
      } catch (serErr) {
        __magicSerialized = '[Non-serializable: ' + (typeof __magicEval) + ']';
      }
      if (typeof __magicResults !== 'undefined') {
        __magicResults.push({ line: ${mc.line}, expression: '${escapedExprForDisplay}', value: __magicSerialized });
      }
    } catch (e) {
      if (typeof __magicResults !== 'undefined') {
        __magicResults.push({ line: ${mc.line}, expression: '${escapedExprForDisplay}', value: null, error: e.message });
      }
    }`;
    }).join('\n') : '';

    const scriptFooter = `
${magicCommentsEval}
    return undefined;
  })();
  
  // Store magic comments results (accessible outside the IIFE since __magicResults is in outer scope)
  __result.magicComments = __magicResults;
  
  // Capture the return value
  const codeResult = resultValue;
  // Safely serialize the result value
  try {
    if (codeResult !== undefined) {
      // Try to stringify to check if it's serializable
      JSON.stringify(codeResult);
      __result.value = codeResult;
    }
  } catch (e) {
    // If value can't be serialized, store a representation
    __result.value = '[Non-serializable value: ' + (typeof codeResult) + ']';
  }
  __result.output = __output;
} catch (error) {
  __result.error = {
    message: error.message,
    stack: error.stack,
    name: error.name
  };
  __result.output = __output;
}

// Output result with a unique marker to separate from console.log output
// Use a replacer function to handle any remaining serialization issues
function safeJsonStringify(obj) {
  const seen = new WeakSet();
  return JSON.stringify(obj, (key, value) => {
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) {
        return '[Circular]';
      }
      seen.add(value);
    }
    if (typeof value === 'function') {
      return '[Function]';
    }
    if (typeof value === 'undefined') {
      return null;
    }
    return value;
  });
}

try {
  process.stdout.write('__MYRUNJS_RESULT_START__\\n');
  process.stdout.write(safeJsonStringify(__result));
  process.stdout.write('\\n__MYRUNJS_RESULT_END__\\n');
} catch (e) {
  // Fallback if stringification still fails
  process.stdout.write('__MYRUNJS_RESULT_START__\\n');
  process.stdout.write(JSON.stringify({ output: __output, error: __result.error, value: '[Serialization error]' }));
  process.stdout.write('\\n__MYRUNJS_RESULT_END__\\n');
}
`;

    // Combine header + user code + footer (user code inserted directly, no template interpolation)
    const execScript = scriptHeader + code + scriptFooter;
    
    const scriptPath = path.join(require('os').tmpdir(), `runjs-${execId}.js`);
    fs.writeFile(scriptPath, execScript, 'utf-8').then(async () => {
      // Find Node.js executable
      const nodeExecutable = await findNodeExecutable();
      
      // Ensure we have a proper PATH for nvm
      const env = { 
        ...process.env,
        NODE_PATH: path.join(userDataPath, 'node_modules')
      };
      
      // Add nvm paths to PATH if they exist
      const homeDir = process.env.HOME || process.env.USERPROFILE || '';
      if (homeDir) {
        const nvmBinPath = path.join(homeDir, '.nvm', 'versions', 'node');
        if (fsSync.existsSync(nvmBinPath)) {
          try {
            const versions = fsSync.readdirSync(nvmBinPath);
            if (versions.length > 0) {
              // Use the latest version
              const sortedVersions = versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
              const latestVersionPath = path.join(nvmBinPath, sortedVersions[0], 'bin');
              if (fsSync.existsSync(latestVersionPath)) {
                env.PATH = `${latestVersionPath}:${env.PATH || ''}`;
                console.log('Added nvm path to environment:', latestVersionPath);
              }
            }
          } catch (e) {
            console.log('Could not add nvm paths:', e.message);
          }
        }
      }
      
      console.log('Executing with Node.js:', nodeExecutable);
      const nodeProcess = spawn(nodeExecutable, [scriptPath], {
        env: env,
        stdio: ['pipe', 'pipe', 'pipe']
      });
      
      executionProcesses.set(execId, nodeProcess);
      
      let stdout = '';
      let stderr = '';
      
      nodeProcess.stdout.on('data', (data) => {
        stdout += data.toString();
      });
      
      nodeProcess.stderr.on('data', (data) => {
        stderr += data.toString();
      });
      
      nodeProcess.on('close', (code) => {
        executionProcesses.delete(execId);
        fs.unlink(scriptPath).catch(() => {});
        
        try {
          // Extract JSON result using markers
          const resultStart = stdout.indexOf('__MYRUNJS_RESULT_START__\n');
          const resultEnd = stdout.indexOf('\n__MYRUNJS_RESULT_END__', resultStart);
          
          if (resultStart !== -1 && resultEnd !== -1) {
            const jsonStr = stdout.substring(resultStart + '__MYRUNJS_RESULT_START__\n'.length, resultEnd);
            const result = JSON.parse(jsonStr);
            resolve(result);
          } else if (stderr && !stdout.includes('__MYRUNJS_RESULT_START__')) {
            // If no result marker found and there's stderr, return error
            resolve({ output: [], error: { message: stderr }, value: undefined });
          } else {
            // Try to find JSON in stdout as fallback
            const jsonMatch = stdout.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const result = JSON.parse(jsonMatch[0]);
              resolve(result);
            } else {
              resolve({ output: [], error: null, value: undefined });
            }
          }
        } catch (e) {
          console.error('Error parsing execution result:', e);
          console.error('Stdout:', stdout);
          console.error('Stderr:', stderr);
          resolve({ output: [], error: { message: e.message || 'Execution failed: ' + (stderr || stdout.substring(0, 200)) }, value: undefined });
        }
      });
      
      nodeProcess.on('error', (error) => {
        executionProcesses.delete(execId);
        fs.unlink(scriptPath).catch(() => {});
        
        let errorMessage = error.message;
        if (error.code === 'ENOENT') {
          errorMessage = `Node.js not found. Please install Node.js and ensure it is accessible.\n\nTried: ${nodeExecutable}\n\nYou can install Node.js from https://nodejs.org/ or using your system's package manager.`;
        }
        
        console.error('Node.js execution error:', errorMessage);
        resolve({ output: [], error: { message: errorMessage, code: error.code }, value: undefined });
      });
    }).catch(err => {
      resolve({ output: [], error: { message: err.message }, value: undefined });
    });
  });
});

ipcMain.handle('stop-execution', async () => {
  executionProcesses.forEach((process) => {
    try {
      process.kill();
    } catch (e) {
      // Ignore errors
    }
  });
  executionProcesses.clear();
  return { success: true };
});
