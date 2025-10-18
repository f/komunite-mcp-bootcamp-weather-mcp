import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import express from 'express';
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticateRequest } from './auth.js';
import {
  addLocation,
  getUserLocations,
  getLocationByLabel,
  deleteLocation,
  deleteAllLocations,
} from './database.js';

// Helper function to convert WMO weather codes to descriptions
function getWeatherDescription(code) {
  const descriptions = {
    0: 'Clear sky',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Foggy',
    48: 'Depositing rime fog',
    51: 'Light drizzle',
    53: 'Moderate drizzle',
    55: 'Dense drizzle',
    56: 'Light freezing drizzle',
    57: 'Dense freezing drizzle',
    61: 'Slight rain',
    63: 'Moderate rain',
    65: 'Heavy rain',
    66: 'Light freezing rain',
    67: 'Heavy freezing rain',
    71: 'Slight snow fall',
    73: 'Moderate snow fall',
    75: 'Heavy snow fall',
    77: 'Snow grains',
    80: 'Slight rain showers',
    81: 'Moderate rain showers',
    82: 'Violent rain showers',
    85: 'Slight snow showers',
    86: 'Heavy snow showers',
    95: 'Thunderstorm',
    96: 'Thunderstorm with slight hail',
    99: 'Thunderstorm with heavy hail',
  };
  return descriptions[code] || 'Unknown';
}

// Open-Meteo API implementation (free, no API key required)
async function getCurrentWeather(location, unit = 'fahrenheit', userId = null) {
  try {
    // If userId is provided, check if location is a label first
    let resolvedLocation = location;
    if (userId) {
      const savedLocation = getLocationByLabel(userId, location);
      if (savedLocation) {
        resolvedLocation = savedLocation.location_name;
        console.log(`[WEATHER] Resolved label "${location}" to "${resolvedLocation}"`);
      }
    }
    
    // Step 1: Geocode the location using Open-Meteo Geocoding API
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(resolvedLocation)}&count=1&language=en&format=json`;
    const geoResponse = await fetch(geoUrl);
    
    if (!geoResponse.ok) {
      return JSON.stringify({ 
        error: `Geocoding failed (${geoResponse.status})` 
      });
    }
    
    const geoData = await geoResponse.json();
    
    if (!geoData.results || geoData.results.length === 0) {
      return JSON.stringify({ 
        error: `Location "${resolvedLocation}" not found` 
      });
    }
    
    const { latitude, longitude, name, country } = geoData.results[0];
    
    // Step 2: Get weather data from Open-Meteo Weather API
    const temperatureUnit = unit === 'celsius' ? 'celsius' : 'fahrenheit';
    const windSpeedUnit = unit === 'celsius' ? 'kmh' : 'mph';
    
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,pressure_msl,cloud_cover&temperature_unit=${temperatureUnit}&wind_speed_unit=${windSpeedUnit}`;
    
    const weatherResponse = await fetch(weatherUrl);
    
    if (!weatherResponse.ok) {
      return JSON.stringify({ 
        error: `Weather API failed (${weatherResponse.status})` 
      });
    }
    
    const weatherData = await weatherResponse.json();
    const current = weatherData.current;
    
    return JSON.stringify({
      location: `${name}, ${country}`,
      temperature: Math.round(current.temperature_2m),
      unit: unit,
      condition: getWeatherDescription(current.weather_code),
      humidity: current.relative_humidity_2m,
      wind_speed: Math.round(current.wind_speed_10m * 10) / 10,
      pressure: current.pressure_msl,
      cloud_cover: current.cloud_cover,
    });
  } catch (error) {
    return JSON.stringify({ 
      error: `Failed to fetch weather data: ${error.message}` 
    });
  }
}

// Start the MCP server with Streamable HTTP transport
async function main() {
  const app = express();
  const PORT = process.env.PORT || 3000;
  const MCP_ENDPOINT = '/mcp';

  // Enable CORS for localhost and expose session header
  app.use(cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like Postman) or localhost origins
      if (!origin || origin.match(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    exposedHeaders: ['Mcp-Session-Id'],
    allowedHeaders: ['Content-Type', 'Mcp-Session-Id', 'Authorization'],
  }));

  app.use(express.json());

  // Health check endpoint
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', server: 'weather-mcp-server' });
  });

  // Map to store transports by session ID
  const transports = {};
  
  // Map to store user info by session ID
  const sessionUsers = {};

  // Handle POST requests for client-to-server communication
  app.post(MCP_ENDPOINT, authenticateRequest, async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    let transport;

    console.log(`[POST ${MCP_ENDPOINT}] Request received`, {
      sessionId: sessionId || 'none',
      method: req.body?.method || 'unknown',
      hasSession: !!(sessionId && transports[sessionId]),
    });

    if (sessionId && transports[sessionId]) {
      // Reuse existing transport
      console.log(`[SESSION] Reusing existing session: ${sessionId}`);
      transport = transports[sessionId];
    } else if (!sessionId && isInitializeRequest(req.body)) {
      console.log('[INIT] New client initialization request');
      // New initialization request - create new transport and server
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sid) => {
          console.log(`[SESSION] New session created: ${sid} for user: ${req.user.name}`);
          console.log(`[SESSION] Active sessions: ${Object.keys(transports).length + 1}`);
          transports[sid] = transport;
          sessionUsers[sid] = req.user;
        },
        enableDnsRebindingProtection: true,
        allowedHosts: ['127.0.0.1', 'localhost', `127.0.0.1:${PORT}`, `localhost:${PORT}`],
      });

      // Clean up transport when closed
      transport.onclose = () => {
        if (transport.sessionId) {
          console.log(`[SESSION] Session closed: ${transport.sessionId}`);
          console.log(`[SESSION] Active sessions: ${Object.keys(transports).length - 1}`);
          delete transports[transport.sessionId];
          delete sessionUsers[transport.sessionId];
        }
      };

      // Create a new server instance for this session
      const sessionServer = new McpServer({
        name: 'weather-server',
        version: '1.0.0',
      });

      // Register tool using the cleaner .tool() API
      sessionServer.tool(
        'get_current_weather',
        'Get the current weather in a location. You can use a saved location label (e.g., "home", "office") or a location name (e.g., "New York", "London").',
        {
          location: z.string().describe('The location to get the weather for (can be a saved label like "home" or a location name)'),
          unit: z.enum(['celsius', 'fahrenheit']).optional().default('celsius').describe('The unit of temperature to use'),
        },
        async ({ location, unit = 'celsius' }) => {
          console.log(`[TOOL] get_current_weather called:`, { location, unit });
          const userId = sessionUsers[transport.sessionId]?.id;
          const weatherData = await getCurrentWeather(location, unit, userId);
          const data = JSON.parse(weatherData);
          
          if (data.error) {
            return {
              content: [
                {
                  type: 'text',
                  text: `Error: ${data.error}`,
                },
              ],
              isError: true,
            };
          }
          
          const weatherText = `Current weather in ${data.location}:
- Temperature: ${data.temperature}°${data.unit === 'fahrenheit' ? 'F' : 'C'}
- Condition: ${data.condition}
- Humidity: ${data.humidity}%
- Wind Speed: ${data.wind_speed} ${data.unit === 'fahrenheit' ? 'mph' : 'km/h'}
- Pressure: ${data.pressure} hPa
- Cloud Cover: ${data.cloud_cover}%`;
          
          return {
            content: [
              {
                type: 'text',
                text: weatherText,
              },
            ],
          };
        }
      );

      // Tool: Add or update a location
      sessionServer.tool(
        'add_location',
        'Save a location with a custom label (e.g., "home", "office", "gym"). You can use this label later when checking weather.',
        {
          label: z.string().describe('A custom label for the location (e.g., "home", "office", "gym")'),
          location: z.string().describe('The actual location name (e.g., "New York", "London", "123 Main St")'),
        },
        async ({ label, location }) => {
          console.log(`[TOOL] add_location called:`, { label, location });
          const userId = sessionUsers[transport.sessionId]?.id;
          
          if (!userId) {
            return {
              content: [
                {
                  type: 'text',
                  text: 'Error: User not authenticated',
                },
              ],
              isError: true,
            };
          }
          
          const result = addLocation(userId, label, location);
          
          if (result.success) {
            return {
              content: [
                {
                  type: 'text',
                  text: `✅ Location saved: "${label}" → "${location}"`,
                },
              ],
            };
          } else {
            return {
              content: [
                {
                  type: 'text',
                  text: `Error: ${result.error}`,
                },
              ],
              isError: true,
            };
          }
        }
      );

      // Tool: List all saved locations
      sessionServer.tool(
        'list_locations',
        'List all your saved locations with their labels',
        {},
        async () => {
          console.log(`[TOOL] list_locations called`);
          const userId = sessionUsers[transport.sessionId]?.id;
          
          if (!userId) {
            return {
              content: [
                {
                  type: 'text',
                  text: 'Error: User not authenticated',
                },
              ],
              isError: true,
            };
          }
          
          const locations = getUserLocations(userId);
          
          if (locations.length === 0) {
            return {
              content: [
                {
                  type: 'text',
                  text: 'You have no saved locations. Use add_location to save one!',
                },
              ],
            };
          }
          
          const locationList = locations
            .map((loc, idx) => `${idx + 1}. "${loc.label}" → ${loc.location_name}`)
            .join('\n');
          
          return {
            content: [
              {
                type: 'text',
                text: `📍 Your saved locations:\n${locationList}`,
              },
            ],
          };
        }
      );

      // Tool: Delete a saved location
      sessionServer.tool(
        'delete_location',
        'Delete a saved location by its label',
        {
          label: z.string().describe('The label of the location to delete'),
        },
        async ({ label }) => {
          console.log(`[TOOL] delete_location called:`, { label });
          const userId = sessionUsers[transport.sessionId]?.id;
          
          if (!userId) {
            return {
              content: [
                {
                  type: 'text',
                  text: 'Error: User not authenticated',
                },
              ],
              isError: true,
            };
          }
          
          const success = deleteLocation(userId, label);
          
          if (success) {
            return {
              content: [
                {
                  type: 'text',
                  text: `✅ Location "${label}" deleted successfully`,
                },
              ],
            };
          } else {
            return {
              content: [
                {
                  type: 'text',
                  text: `Error: Location "${label}" not found`,
                },
              ],
              isError: true,
            };
          }
        }
      );

      await sessionServer.connect(transport);
    } else {
      // Invalid request
      res.status(400).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Bad Request: No valid session ID provided',
        },
        id: null,
      });
      return;
    }

    // Handle the request
    await transport.handleRequest(req, res, req.body);
  });

  // Handle GET requests for server-to-client notifications via SSE
  app.get(MCP_ENDPOINT, authenticateRequest, async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    
    console.log(`[GET ${MCP_ENDPOINT}] SSE connection request`, {
      sessionId: sessionId || 'none',
      hasSession: !!(sessionId && transports[sessionId]),
    });
    
    if (!sessionId || !transports[sessionId]) {
      console.log(`[GET ${MCP_ENDPOINT}] Rejected: Invalid or missing session ID`);
      res.status(400).send('Invalid or missing session ID');
      return;
    }

    console.log(`[SSE] Opening SSE stream for session: ${sessionId}`);
    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  });

  // Handle DELETE requests for session termination
  app.delete(MCP_ENDPOINT, authenticateRequest, async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    
    console.log(`[DELETE ${MCP_ENDPOINT}] Session termination request`, {
      sessionId: sessionId || 'none',
    });
    
    if (!sessionId || !transports[sessionId]) {
      res.status(400).send('Invalid or missing session ID');
      return;
    }

    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
  });

  app.listen(PORT, '127.0.0.1', () => {
    console.log('='.repeat(60));
    console.log('Weather MCP Server Started');
    console.log('='.repeat(60));
    console.log(`Server: http://127.0.0.1:${PORT}`);
    console.log(`MCP endpoint: http://127.0.0.1:${PORT}${MCP_ENDPOINT}`);
    console.log(`Health check: http://127.0.0.1:${PORT}/health`);
    console.log('='.repeat(60));
    console.log('Waiting for connections...');
    console.log('');
  });
}

main().catch((error) => {
  console.error('Fatal error in main():', error);
  process.exit(1);
});
