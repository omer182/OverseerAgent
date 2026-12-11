# Overseer Agent

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/riothefirst)

OverseerAgent is a Node.js server that uses AI for natural language understanding and integrates with [Overseerr](https://overseerr.dev/) to request your favorite movies or TV shows using simple prompts.

## Features

- Accepts natural language prompts to request movies or TV shows
- Uses configurable AI models (Google Gemini, Anthropic Claude) to extract intent and media details
- Searches and requests media via Overseerr API
- Supports custom profiles (e.g., Hebrew content)
- Docker-ready and easy to deploy

## Requirements

- Node.js 20+
- Access to [Overseerr](https://overseerr.dev/) instance and API key
- Access to a supported AI provider:
  - [Google Gemini API](https://ai.google.dev/) (e.g., Gemini 2.5 Pro)
  - [Anthropic Claude API](https://docs.anthropic.com/claude/reference/getting-started) (specifically Claude 3.7 Sonnet when `LLM_PROVIDER=anthropic`)

## Setup

1. **Clone the repository:**
   ```sh
   git clone https://github.com/yourusername/overseer-mcp.git
   cd overseer-mcp
   ```
2. **Install dependencies:**
   ```sh
   npm install
   ```
3. **Configure environment variables:**
   Create a `.env` file and update the values:
   
   **For Google Gemini (recommended):**
   ```env
   LLM_PROVIDER=gemini
   LLM_API_KEY=your_gemini_api_key
   OVERSEERR_API_KEY=your_overseerr_api_key
   OVERSEERR_URL=http://your_overseerr_instance
   ```
   
   **For Anthropic Claude (uses Claude 3.7 Sonnet):**
   ```env
   LLM_PROVIDER=anthropic
   LLM_API_KEY=your_anthropic_api_key
   OVERSEERR_API_KEY=your_overseerr_api_key
   OVERSEERR_URL=http://your_overseerr_instance
   ```
   **Protect the endpoint (strongly recommended):**
   ```env
   # When set, POST /api/prompt requires the header  Authorization: Bearer <PROMPT_TOKEN>
   # and answers 401 without it. When unset, the endpoint is open and the server
   # logs a warning at startup. Generate one with:  openssl rand -hex 32
   PROMPT_TOKEN=a_long_random_string
   ```
   Optional limits (defaults shown): `RATE_LIMIT_PER_MINUTE=10`, `RATE_LIMIT_PER_DAY=100`,
   `MAX_SEASONS_PER_REQUEST=10`. See [Security](#security).
4. **Run the server:**
   ```sh
   npm run build
   ```
   ```sh
   npm start
   ```
5. **Access the API:**
   Open your browser and go to `http://localhost::4000`


## Usage

Send a POST request to `/api/prompt` with a JSON body containing your prompt.


```json
{
  "prompt": "download season 7 and 8 of lost"
}
```


Language Support:

```json
{ "prompt": "Download the movie catch me if you can in spanish" }
```

4K example:

```json
{ "prompt": "Please download Avengers in 4K" }
```

Expected LLM extraction (example):

```json
{ "title": "The Avengers", "mediaType": "movie", "profile": 8 }
```

You can update `src/config/index.ts` with your own Sonarr/Radarr profile IDs by querying your services (for example: `http://homeserver.local:5055/api/v1/service/sonarr/0` and `http://homeserver.local:5055/api/v1/service/radarr/0`) and build your `profileMap` accordingly.


Some other prompt examples:
- "download all season of breaking bad"
- "download Aladdin in hebrew"
- "download the latest season of solo leveling"
## Docker Compose / Portainer

You can easily deploy OverseerAgent using Docker Compose, which also works seamlessly with Portainer.

**Add to your Docker Compose**

   ```yaml
   version: "3.8"
   services:
     overseeragent:
       image: ghcr.io/omer182/overseeragent:latest # Or your custom built image
       container_name: overseeragent
       ports:
         - 4000:4000
       environment:
         - OVERSEERR_URL=http://overseerr:5055 # Example: if overseerr is in the same stack
         - OVERSEERR_API_KEY=your_overseerr_api_key
         # Currently supports gemini and anthropic LLM providers
         - LLM_PROVIDER=gemini/anthropic 
         - LLM_API_KEY=your_llm_api_key
         # Callers must send "Authorization: Bearer <this value>"
         - PROMPT_TOKEN=a_long_random_string
       restart: unless-stopped
   ```

   - Replace the environment variable values with your actual secrets.
   - If you run Overseerr in the same stack, use the service name (`overseerr`) for `OVERSEERR_URL`.

Your OverseerAgent API will be available at `http://<your-server>:4000`.

## Using Siri Shortcuts to Call Overseer Agent

You can create a Siri Shortcut to request media using your voice. Here’s how:

1. **Ask for Text**
   - Action: *Ask for Input*
   - Prompt: `What do you want to download?`
   - Store the result as `Prompt`

2. **Get Contents of URL**
   - Action: *Get Contents of URL*
   - Method: `POST`
   - URL: `http://<your-server>:4000/api/prompt`
   - Request Body: `JSON`
     - Add a field:
       - Key: `prompt`
       - Value: `Prompt` (the variable from step 1)
   - Headers:
     - Key: `Content-Type`
     - Value: `application/json`
     - Key: `Authorization`
     - Value: `Bearer <your PROMPT_TOKEN>` (required when `PROMPT_TOKEN` is set on the server)
   - Store the result as `Response`

3. **Get Dictionary Value**
   - Action: *Get Dictionary Value*
   - Get the value for key: `message` from `Response`

4. **Speak Text**
   - Action: *Speak Text*
   - Speak the value from step 3

**How it works:**  
- Siri will ask what you want to download.
- It will send your request to Overseer Agent.
- It will read out the response message.

You can trigger this shortcut by saying, “Hey Siri, [your shortcut name]”.

## Security

`POST /api/prompt` spends LLM credit and creates Overseerr requests with your API key, so treat it as a privileged endpoint:

- **Authentication:** set `PROMPT_TOKEN`. The server then requires `Authorization: Bearer <token>` (constant-time comparison) and returns `401` otherwise. Without `PROMPT_TOKEN` the endpoint is unauthenticated and a warning is logged at startup — only acceptable behind another access control.
- **Input limits:** the body is capped at 4 KB and `prompt` must be a string of at most 300 characters.
- **Rate limit:** 10 requests per minute and 100 per day in total (in memory, reset on restart), answered with `429` and `Retry-After`. Requests rejected for a missing/incorrect token do not count.
- **Profiles:** the quality profile chosen by the LLM is only used if it is one of the ids configured in `profileMap` for that media type; otherwise the default profile is used.
- **Season cap:** one request covers at most `MAX_SEASONS_PER_REQUEST` (10) seasons. Shows are handled season by season: only seasons that are not already requested, processing or available are requested, as an explicit list. "All seasons" of a longer show requests the first 10 that are still missing, and the response says so — ask again for the rest. If the show's season list cannot be read, "all seasons" is refused rather than sent uncapped.
- **No CORS headers** are sent; the API is not meant to be called from web pages.
- The Docker image runs as the unprivileged `node` user.

## License
Free to use for any purpose.

## Credits

Created by Omer S. aka Rio.

**Contributors:**  
- [kobik](https://github.com/kobik)