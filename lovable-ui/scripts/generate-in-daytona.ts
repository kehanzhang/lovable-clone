import { Daytona } from "@daytonaio/sdk";
import * as dotenv from "dotenv";
import * as path from "path";

// Load environment variables
dotenv.config({ path: path.join(__dirname, "../../.env") });

async function generateWebsiteInDaytona(
  sandboxIdArg?: string,
  prompt?: string,
  modelName: string = "claude"
) {
  console.log(`🚀 Starting website generation in Daytona sandbox using ${modelName}...\n`);

  if (!process.env.DAYTONA_API_KEY) {
    console.error("ERROR: DAYTONA_API_KEY must be set");
    process.exit(1);
  }

  const daytona = new Daytona({
    apiKey: process.env.DAYTONA_API_KEY,
  });

  let sandbox;
  let sandboxId = sandboxIdArg;

  try {
    // Step 1: Create or get sandbox
    if (sandboxId) {
      console.log(`1. Using existing sandbox: ${sandboxId}`);
      // Get existing sandbox
      const sandboxes = await daytona.list();
      sandbox = sandboxes.find((s: any) => s.id === sandboxId);
      if (!sandbox) {
        throw new Error(`Sandbox ${sandboxId} not found`);
      }
      console.log(`✓ Connected to sandbox: ${sandbox.id}`);
    } else {
      console.log("1. Creating new Daytona sandbox...");
      sandbox = await daytona.create({
        public: true,
        image: "node:20",
      });
      sandboxId = sandbox.id;
      console.log(`✓ Sandbox created: ${sandboxId}`);
    }

    // Get the root directory
    const rootDir = await sandbox.getUserRootDir();
    console.log(`✓ Working directory: ${rootDir}`);

    // Step 2: Create project directory
    console.log("\n2. Setting up project directory...");
    const projectDir = `${rootDir}/website-project`;
    await sandbox.process.executeCommand(`mkdir -p ${projectDir}`, rootDir);
    console.log(`✓ Created project directory: ${projectDir}`);

    // Step 3: Initialize npm project
    console.log("\n3. Initializing npm project...");
    await sandbox.process.executeCommand("npm init -y", projectDir);
    console.log("✓ Package.json created");

    // Step 4: Install Dependencies based on model
    console.log(`\n4. Installing dependencies for ${modelName}...`);
    let installCommand = "npm install @anthropic-ai/claude-code@latest";
    if (modelName === "gemini") {
      installCommand = "npm install @google/genai antigravity-awesome-skills";
    } else if (modelName === "openrouter") {
      installCommand = "npm install openai";
    }

    const installResult = await sandbox.process.executeCommand(
      installCommand,
      projectDir,
      undefined,
      180000 // 3 minute timeout
    );

    if (installResult.exitCode !== 0) {
      console.error("Installation failed:", installResult.result);
      throw new Error(`Failed to install SDKs for ${modelName}`);
    }
    console.log(`✓ SDKs for ${modelName} installed`);

    // Verify installation
    console.log("\n5. Verifying installation...");
    const checkInstall = await sandbox.process.executeCommand(
      `ls -la node_modules`,
      projectDir
    );
    // console.log("Installation check:", checkInstall.result);

    // Step 6: Create the generation script file
    console.log("\n6. Creating generation script file...");

    const finalPrompt = `${
      prompt || "Create a modern blog website with markdown support and a dark theme"
    }

Important requirements:
- Create a NextJS app with TypeScript and Tailwind CSS
- Use the app directory structure
- Create all files in the current directory
- Include a package.json with all necessary dependencies
- Make the design modern and responsive
- Add at least a home page and one other page
- Include proper navigation between pages
`;

    let generationScript = "";

    if (modelName === "claude") {
      generationScript = `const { query } = require('@anthropic-ai/claude-code');
const fs = require('fs');

async function generateWebsite() {
  console.log('Starting website generation with Claude Code...');
  console.log('Working directory:', process.cwd());
  
  const messages = [];
  const abortController = new AbortController();
  
  try {
    for await (const message of query({
      prompt: \`${finalPrompt}\`,
      abortController: abortController,
      options: {
        maxTurns: 20,
        allowedTools: [
          'Read', 'Write', 'Edit', 'MultiEdit', 'Bash', 'LS', 'Glob', 'Grep'
        ]
      }
    })) {
      messages.push(message);
      
      // Log progress
      if (message.type === 'text') {
        console.log('[Claude]:', (message.text || '').substring(0, 80) + '...');
        console.log('__CLAUDE_MESSAGE__', JSON.stringify({ type: 'assistant', content: message.text }));
      } else if (message.type === 'tool_use') {
        console.log('[Tool]:', message.name, message.input?.file_path || '');
        console.log('__TOOL_USE__', JSON.stringify({ 
          type: 'tool_use', 
          name: message.name, 
          input: message.input 
        }));
      } else if (message.type === 'result') {
        console.log('__TOOL_RESULT__', JSON.stringify({ 
          type: 'tool_result', 
          result: message.result 
        }));
      }
    }
    
    console.log('\\nGeneration complete!');
    fs.writeFileSync('generation-log.json', JSON.stringify(messages, null, 2));
    
  } catch (error) {
    console.error('Generation error:', error);
    process.exit(1);
  }
}

generateWebsite().catch(console.error);`;

    } else if (modelName === "gemini") {
      generationScript = `const { GoogleGenAI } = require('@google/genai');
const fs = require('fs');
const { execSync } = require('child_process');

async function generateWebsite() {
  console.log('Starting website generation with Gemini...');
  console.log('Working directory:', process.cwd());

  if (!process.env.GEMINI_API_KEY) {
     console.error("GEMINI_API_KEY is required");
     process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const messages = [];

  // Antigravity skills implementation for Gemini
  const tools = [
    {
      functionDeclarations: [
        {
          name: "Write",
          description: "Write content to a file",
          parameters: {
            type: "OBJECT",
            properties: {
              file_path: { type: "STRING" },
              content: { type: "STRING" }
            },
            required: ["file_path", "content"]
          }
        },
        {
          name: "Bash",
          description: "Execute a bash command",
          parameters: {
            type: "OBJECT",
            properties: {
              command: { type: "STRING" }
            },
            required: ["command"]
          }
        }
      ]
    }
  ];

  try {
    const chat = ai.chats.create({
      model: 'gemini-2.5-flash',
      config: {
        systemInstruction: "You are an expert full-stack developer. Create the application by using the provided tools. Create package.json first if needed.",
        tools: tools
      }
    });

    console.log('[Gemini]: Processing prompt...');
    let response = await chat.sendMessage(\`${finalPrompt}\`);

    // Simple mock event loop for tool calling
    for (let i = 0; i < 20; i++) {
        if (response.text) {
             console.log('[Gemini]:', response.text.substring(0, 80) + '...');
             console.log('__CLAUDE_MESSAGE__', JSON.stringify({ type: 'assistant', content: response.text }));
        }

        if (!response.functionCalls || response.functionCalls.length === 0) {
            break;
        }

        const functionResponses = [];

        for (const call of response.functionCalls) {
            const name = call.name;
            const args = call.args;

            console.log('[Tool]:', name, args.file_path || args.command || '');
            console.log('__TOOL_USE__', JSON.stringify({
              type: 'tool_use',
              name: name,
              input: args
            }));

            let resultStr = "Success";
            try {
                if (name === "Write") {
                    const path = require('path');
                    const dir = path.dirname(args.file_path);
                    if (dir !== '.') {
                        fs.mkdirSync(dir, { recursive: true });
                    }
                    fs.writeFileSync(args.file_path, args.content);
                } else if (name === "Bash") {
                    resultStr = execSync(args.command).toString();
                }
            } catch (err) {
                resultStr = "Error: " + err.message;
            }

            console.log('__TOOL_RESULT__', JSON.stringify({
              type: 'tool_result',
              result: resultStr
            }));

            functionResponses.push({
               name: name,
               response: { result: resultStr }
            });
        }

        // Send function results back
        response = await chat.sendMessage(functionResponses.map(fr => ({
          functionResponse: {
            name: fr.name,
            response: fr.response
          }
        })));
    }

    console.log('\\nGeneration complete!');
  } catch (error) {
    console.error('Generation error:', error);
    process.exit(1);
  }
}

generateWebsite().catch(console.error);`;

    } else if (modelName === "openrouter") {
      generationScript = `const { OpenAI } = require('openai');
const fs = require('fs');
const { execSync } = require('child_process');

async function generateWebsite() {
  console.log('Starting website generation with OpenRouter...');
  console.log('Working directory:', process.cwd());

  if (!process.env.OPENROUTER_API_KEY) {
     console.error("OPENROUTER_API_KEY is required");
     process.exit(1);
  }

  const openai = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY,
  });

  const messages = [
    { role: "system", content: "You are an expert full-stack developer. Create the application by using the provided tools. Create package.json first if needed." },
    { role: "user", content: \`${finalPrompt}\` }
  ];

  const tools = [
    {
      type: "function",
      function: {
        name: "Write",
        description: "Write content to a file",
        parameters: {
          type: "object",
          properties: {
            file_path: { type: "string" },
            content: { type: "string" }
          },
          required: ["file_path", "content"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "Bash",
        description: "Execute a bash command",
        parameters: {
          type: "object",
          properties: {
            command: { type: "string" }
          },
          required: ["command"]
        }
      }
    }
  ];

  try {
    for (let i = 0; i < 20; i++) {
        const response = await openai.chat.completions.create({
            model: "anthropic/claude-3.5-sonnet", // Defaulting to sonnet on openrouter
            messages: messages,
            tools: tools,
            tool_choice: "auto",
        });

        const message = response.choices[0].message;
        messages.push(message);

        if (message.content) {
             console.log('[OpenRouter]:', message.content.substring(0, 80) + '...');
             console.log('__CLAUDE_MESSAGE__', JSON.stringify({ type: 'assistant', content: message.content }));
        }

        if (!message.tool_calls || message.tool_calls.length === 0) {
            break;
        }

        for (const toolCall of message.tool_calls) {
            const name = toolCall.function.name;
            const args = JSON.parse(toolCall.function.arguments);

            console.log('[Tool]:', name, args.file_path || args.command || '');
            console.log('__TOOL_USE__', JSON.stringify({
              type: 'tool_use',
              name: name,
              input: args
            }));

            let resultStr = "Success";
            try {
                if (name === "Write") {
                    const path = require('path');
                    const dir = path.dirname(args.file_path);
                    if (dir !== '.') {
                        fs.mkdirSync(dir, { recursive: true });
                    }
                    fs.writeFileSync(args.file_path, args.content);
                } else if (name === "Bash") {
                    resultStr = execSync(args.command).toString();
                }
            } catch (err) {
                resultStr = "Error: " + err.message;
            }

            console.log('__TOOL_RESULT__', JSON.stringify({
              type: 'tool_result',
              result: resultStr
            }));

            messages.push({
                tool_call_id: toolCall.id,
                role: "tool",
                name: name,
                content: resultStr,
            });
        }
    }
    
    console.log('\\nGeneration complete!');
  } catch (error) {
    console.error('Generation error:', error);
    process.exit(1);
  }
}

generateWebsite().catch(console.error);`;
    }

    // Write the script to a file
    await sandbox.process.executeCommand(
      `cat > generate.js << 'SCRIPT_EOF'
${generationScript}
SCRIPT_EOF`,
      projectDir
    );
    console.log("✓ Generation script written to generate.js");

    // Verify the script was created
    const checkScript = await sandbox.process.executeCommand(
      "ls -la generate.js && head -5 generate.js",
      projectDir
    );
    console.log("Script verification:", checkScript.result);

    // Step 7: Run the generation script
    console.log(`\n7. Running ${modelName} generation...`);
    console.log(`Prompt: "${prompt || "Create a modern blog website"}"`);
    console.log("\nThis may take several minutes...\n");

    const genResult = await sandbox.process.executeCommand(
      "node generate.js",
      projectDir,
      {
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || "",
        GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
        OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || "",
        NODE_PATH: `${projectDir}/node_modules`,
      },
      600000 // 10 minute timeout
    );

    console.log("\nGeneration output:");
    console.log(genResult.result);

    if (genResult.exitCode !== 0) {
      throw new Error("Generation failed");
    }

    // Step 8: Check generated files
    console.log("\n8. Checking generated files...");
    const filesResult = await sandbox.process.executeCommand(
      "ls -la",
      projectDir
    );
    console.log(filesResult.result);

    // Step 9: Install dependencies if package.json was updated
    const hasNextJS = await sandbox.process.executeCommand(
      "test -f package.json && grep -q next package.json && echo yes || echo no",
      projectDir
    );

    if (hasNextJS.result?.trim() === "yes") {
      console.log("\n9. Installing project dependencies...");
      const npmInstall = await sandbox.process.executeCommand(
        "npm install",
        projectDir,
        undefined,
        300000 // 5 minute timeout
      );

      if (npmInstall.exitCode !== 0) {
        console.log("Warning: npm install had issues:", npmInstall.result);
      } else {
        console.log("✓ Dependencies installed");
      }

      // Step 10: Start dev server in background
      console.log("\n10. Starting development server in background...");

      // Start the server in background using nohup
      await sandbox.process.executeCommand(
        `nohup npm run dev > dev-server.log 2>&1 &`,
        projectDir,
        { PORT: "3000" }
      );

      console.log("✓ Server started in background");

      // Wait a bit for server to initialize
      console.log("Waiting for server to start...");
      await new Promise((resolve) => setTimeout(resolve, 8000));

      // Check if server is running
      const checkServer = await sandbox.process.executeCommand(
        "curl -s -o /dev/null -w '%{http_code}' http://localhost:3000 || echo 'failed'",
        projectDir
      );

      if (checkServer.result?.trim() === '200') {
        console.log("✓ Server is running!");
      } else {
        console.log("⚠️  Server might still be starting...");
        console.log("You can check logs with: cat dev-server.log");
      }
    }

    // Step 11: Get preview URL
    console.log("\n11. Getting preview URL...");
    const preview = await sandbox.getPreviewLink(3000);

    console.log("\n✨ SUCCESS! Website generated!");
    console.log("\n📊 SUMMARY:");
    console.log("===========");
    console.log(`Sandbox ID: ${sandboxId}`);
    console.log(`Project Directory: ${projectDir}`);
    console.log(`Preview URL: ${preview.url}`);
    if (preview.token) {
      console.log(`Access Token: ${preview.token}`);
    }

    console.log("\n🌐 VISIT YOUR WEBSITE:");
    console.log(preview.url);

    console.log("\n💡 TIPS:");
    console.log("- The sandbox will stay active for debugging");
    console.log("- Server logs: SSH in and run 'cat website-project/dev-server.log'");
    console.log(
      `- To get preview URL again: npx tsx scripts/get-preview-url.ts ${sandboxId}`
    );
    console.log(
      `- To reuse this sandbox: npx tsx scripts/generate-in-daytona.ts ${sandboxId}`
    );
    console.log(`- To remove: npx tsx scripts/remove-sandbox.ts ${sandboxId}`);

    return {
      success: true,
      sandboxId: sandboxId,
      projectDir: projectDir,
      previewUrl: preview.url,
    };
  } catch (error: any) {
    console.error("\n❌ ERROR:", error.message);

    if (sandbox) {
      console.log(`\nSandbox ID: ${sandboxId}`);
      console.log("The sandbox is still running for debugging.");

      // Try to get debug info
      try {
        const debugInfo = await sandbox.process.executeCommand(
          "pwd && echo '---' && ls -la && echo '---' && test -f generate.js && cat generate.js | head -20 || echo 'No script'",
          `${await sandbox.getUserRootDir()}/website-project`
        );
        console.log("\nDebug info:");
        console.log(debugInfo.result);
      } catch (e) {
        // Ignore
      }
    }

    throw error;
  }
}

// Main execution
async function main() {
  const args = process.argv.slice(2);
  let sandboxId: string | undefined;
  let prompt: string | undefined;
  let modelName = "claude";

  // Parse arguments
  if (args.length > 0) {
    // Check if first arg is a sandbox ID (UUID format)
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (uuidRegex.test(args[0])) {
      sandboxId = args[0];
      prompt = args[1];
      if (args.length > 2) modelName = args[2];
    } else {
      prompt = args[0];
      if (args.length > 1) modelName = args[1];
    }
  }

  if (!prompt) {
    prompt =
      "Create a modern blog website with markdown support and a dark theme. Include a home page, blog listing page, and individual blog post pages.";
  }

  console.log("📝 Configuration:");
  console.log(
    `- Sandbox: ${sandboxId ? `Using existing ${sandboxId}` : "Creating new"}`
  );
  console.log(`- Prompt: ${prompt}`);
  console.log();

  try {
    await generateWebsiteInDaytona(sandboxId, prompt, modelName);
  } catch (error) {
    console.error("Failed to generate website:", error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on("SIGINT", () => {
  console.log("\n\n👋 Exiting... The sandbox will continue running.");
  process.exit(0);
});

main();
