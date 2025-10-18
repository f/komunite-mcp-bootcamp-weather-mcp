# Weather MCP Server with User Authentication & Location Management

This project demonstrates an advanced Model Context Protocol (MCP) server with user authentication, personalized location management, and weather data retrieval using Open-Meteo's free API.

## Features

- **🔐 Bearer Token Authentication**: Secure user authentication using header-based tokens
- **📍 Personal Location Management**: Save and manage custom location labels (e.g., "home", "office")
- **🌤️ Smart Weather Queries**: Check weather using saved labels or direct location names
- **💾 SQLite Database**: Persistent storage for users and their locations
- **🆓 Free Weather API**: Uses Open-Meteo API - no API key required!
- **🔄 HTTP/SSE Transport**: RESTful API with Server-Sent Events for real-time updates
- **🛠️ Multiple Tools**: Weather lookup, location management (add, list, delete)

## Prerequisites

- Node.js (v18 or higher recommended)
- OpenAI API Key

## Setup

### 1. Install dependencies:
```bash
npm install
```

### 2. Create a user and get authentication token:
```bash
node create-user.js "Your Name"
```

This will output your authentication token and Claude Desktop configuration. **Save the token securely!**

### 3. Start the MCP server:
```bash
node server.js
```

The server will start on `http://127.0.0.1:3000`

### 4. Configure Claude Desktop

Add the configuration to your Claude Desktop config file:

**macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`

**Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "weather-server": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://127.0.0.1:3000/mcp",
        "--header",
        "Authorization: Bearer YOUR_TOKEN_HERE"
      ],
      "env": {
        "AUTH_TOKEN": "YOUR_TOKEN_HERE"
      }
    }
  }
}
```

Replace `YOUR_TOKEN_HERE` with the token from step 2.

## Usage Examples

Once connected via Claude Desktop, you can:

### Basic Weather Queries
- "What is the weather like in San Francisco?"
- "Tell me the current weather in Tokyo"
- "How's the weather in Paris?"

### Save Personal Locations
- "Save my home location as New York"
- "Add my office location as San Francisco"
- "Save the gym location as 123 Main Street, Boston"

### Query Using Saved Labels
- "What's the weather at home?"
- "How's the weather at the office?"
- "Check the weather at the gym"

### Manage Locations
- "List all my saved locations"
- "Show my locations"
- "Delete my home location"

## How It Works

1. **Authentication**: Client sends Bearer token in Authorization header
2. **User Validation**: Server validates token against SQLite database
3. **Session Creation**: Server creates authenticated session with user context
4. **Tool Discovery**: Client discovers available MCP tools from server
5. **Tool Execution**: 
   - Weather queries resolve location labels to actual addresses
   - Location management stores data per-user in database
   - All operations are scoped to the authenticated user
6. **Weather Data**: Server fetches real-time weather from Open-Meteo API
7. **Response**: Results returned to client with user-specific context

## Architecture

```
┌─────────────────────────────────────────────┐
│        Claude Desktop / MCP Client          │
│  (with Authorization: Bearer token)         │
└─────────────────┬───────────────────────────┘
                  │ HTTP/SSE + Auth Header
                  ▼
┌─────────────────────────────────────────────┐
│           server.js (MCP Server)            │
│  ┌───────────────────────────────────────┐  │
│  │  Authentication Middleware            │  │
│  │           ↓                           │  │
│  │  Session Management (per-user)        │  │
│  │           ↓                           │  │
│  │  MCP Tools:                           │  │
│  │  - get_current_weather                │  │
│  │  - add_location                       │  │
│  │  - list_locations                     │  │
│  │  - delete_location                    │  │
│  └───────────────────────────────────────┘  │
│                 ↓                           │
│  ┌───────────────────────────────────────┐  │
│  │     SQLite Database (weather.db)      │  │
│  │  - users table                        │  │
│  │  - locations table                    │  │
│  └───────────────────────────────────────┘  │
└─────────────────┬───────────────────────────┘
                  │
                  ▼
         Open-Meteo Weather API
```

## MCP Tools

### 1. `get_current_weather`
Fetches real-time weather data for any location or saved label.
- **Parameters**:
  - `location` (string): Location name or saved label (e.g., "New York", "home")
  - `unit` (enum): Temperature unit - "celsius" or "fahrenheit" (default: celsius)
- **Returns**: Temperature, condition, humidity, wind speed, pressure, cloud cover
- **Special**: Automatically resolves saved location labels to addresses

### 2. `add_location`
Save a location with a custom label for quick access.
- **Parameters**:
  - `label` (string): Custom label (e.g., "home", "office", "gym")
  - `location` (string): Actual location name or address
- **Returns**: Confirmation message
- **Note**: Replaces existing label if it already exists

### 3. `list_locations`
Display all saved locations for the authenticated user.
- **Parameters**: None
- **Returns**: List of all saved locations with their labels

### 4. `delete_location`
Remove a saved location by its label.
- **Parameters**:
  - `label` (string): Label of the location to delete
- **Returns**: Confirmation or error message

## Project Structure

```
komunite-bootcamp-mcp/
├── server.js              # MCP HTTP server with authentication
├── database.js            # SQLite database operations
├── auth.js                # Authentication middleware
├── create-user.js         # User creation utility script
├── index.js               # OpenAI function calling example (legacy)
├── package.json           # Dependencies and scripts
├── weather.db             # SQLite database (created on first run)
└── README.md             # This file
```

## Database Schema

### Users Table
```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  auth_token TEXT UNIQUE NOT NULL,
  name TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
```

### Locations Table
```sql
CREATE TABLE locations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  label TEXT NOT NULL,
  location_name TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(user_id, label)
)
```

## Security Features

- **Bearer Token Authentication**: All MCP endpoints require valid authentication
- **User Isolation**: Each user can only access their own locations
- **Session Management**: Secure session handling with user context
- **Token-Based Access**: UUID-based tokens for secure authentication
- **Database Constraints**: Foreign key constraints ensure data integrity

## Customization

### Adding Custom MCP Tools

1. Open `server.js`
2. Register a new tool after existing tools:
```javascript
sessionServer.tool(
  'your_tool_name',
  'Tool description',
  {
    param1: z.string().describe('Parameter description'),
  },
  async ({ param1 }) => {
    const userId = sessionUsers[transport.sessionId]?.id;
    // Your tool logic here
    return {
      content: [{ type: 'text', text: 'Result' }],
    };
  }
);
```

3. The tool will automatically be discovered by clients

## Notes

- Based on the **Model Context Protocol (MCP)** specification
- Uses **@modelcontextprotocol/sdk** for MCP server implementation
- **HTTP/SSE transport**: RESTful API with Server-Sent Events for streaming
- **SQLite Database**: Lightweight, file-based database with better-sqlite3
- **Bearer Token Auth**: Industry-standard authentication method
- Uses **Open-Meteo API** - free and open-source weather API
- No API key required for weather data!
- Per-user location management with database isolation
- Automatic label resolution for convenient weather queries

## References

- [Model Context Protocol Documentation](https://modelcontextprotocol.io/)
- [Open-Meteo Weather API](https://open-meteo.com/)
