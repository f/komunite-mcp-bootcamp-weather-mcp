import { createUser } from './database.js';

// Get user name from command line arguments
const userName = process.argv[2] || 'Default User';

console.log('Creating new user...\n');

const { userId, authToken } = createUser(userName);

console.log('✅ User created successfully!\n');
console.log('User Details:');
console.log('─'.repeat(60));
console.log(`User ID:    ${userId}`);
console.log(`Name:       ${userName}`);
console.log(`Auth Token: ${authToken}`);
console.log('─'.repeat(60));
console.log('\nConfiguration for Claude Desktop:');
console.log('─'.repeat(60));
console.log(`{
  "mcpServers": {
    "weather-server": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://127.0.0.1:3000/mcp",
        "--header",
        "Authorization: Bearer ${authToken}"
      ],
      "env": {
        "AUTH_TOKEN": "${authToken}"
      }
    }
  }
}`);
console.log('─'.repeat(60));
console.log('\n⚠️  Save this token securely! You will need it to authenticate.\n');

process.exit(0);
