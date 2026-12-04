# Research AI Assistant

\<p align="center">   \<strong>An intelligent workspace for academic research and document analysis.\</strong> \</p>

\<p align="center">   Research smarter. Understand deeper. Discover faster. \</p>

---

## Overview

**Research AI** is an AI-powered academic research assistant built to make research paper analysis, information discovery, and academic exploration more efficient.

The platform combines intelligent document processing with context-aware AI conversations, allowing users to interact with research material, explore important findings, generate structured insights, and organize their research within a centralized workspace.

Powered by Google's Gemini API and built with React, TypeScript, Node.js, and Firebase, Research AI brings multiple research workflows together in one application.

## Features

### AI-Powered Research Assistant

- Context-aware conversations powered by Google Gemini.
- Ask questions and explore information from research documents.
- Generate structured academic responses and research insights.
- Continue conversations with document context.

### Document Analysis

- Upload PDF research papers for analysis.
- Extract and process document content.
- Ask questions about uploaded research material.
- Analyze academic information through AI-assisted conversations.

### Research Workspace

- Create and organize research projects.
- Manage research conversations.
- Access recent and saved research materials.
- Save important findings for future reference.
- Work within a centralized research environment.

### User Authentication

- Firebase Authentication integration.
- User-specific workspace and research data.
- Secure session management using HttpOnly cookies.
- Personalized account preferences.

### Personalized Settings

- Manage account preferences.
- Customize AI interaction preferences.
- Configure workspace settings.
- Access account and pricing information.

---

## Technology Stack

| Layer               | Technologies            |
| ------------------- | ----------------------- |
| Frontend            | React 19, TypeScript    |
| Build Tool          | Vite                    |
| Styling             | CSS, Tailwind CSS       |
| Backend             | Node.js, Express.js     |
| AI Integration      | Google Gemini API       |
| Authentication      | Firebase Authentication |
| Database            | Cloud Firestore         |
| Document Processing | unpdf                   |
| Session Management  | JOSE, HttpOnly Cookies  |
| API Integration     | Google GenAI SDK        |
| Version Control     | Git, GitHub             |

---

## Application Architecture

Research AI is organized into three frontend applications supported by a centralized backend.

```text
                 RESEARCH AI
                      |
          +-----------+-----------+
          |           |           |
       Landing      Sign In      Research
        Page         Page        Workspace
          |           |           |
          +-----------+-----------+
                      |
               Express Backend
                      |
          +-----------+-----------+
          |           |           |
        Gemini     Firebase     Document
         API       Services     Processing
                      |
              Cloud Firestore
```

### Application Routes

| Route   | Description        |
| ------- | ------------------ |
| `/`     | Landing Page       |
| `/auth` | Authentication     |
| `/chat` | Research Workspace |
| `/api`  | Backend API        |

---

## Project Structure

```text
ResearchAI/
│
├── 1_landing_page/
│   ├── src/
│   ├── package.json
│   └── vite.config.ts
│
├── 2_sign_in/
│   ├── src/
│   ├── package.json
│   └── vite.config.ts
│
├── 3_chat_page/
│   ├── src/
│   ├── components/
│   ├── lib/
│   └── vite.config.ts
│
├── server/
│   ├── auth.ts
│   ├── config.ts
│   ├── firebaseStorage.ts
│   ├── firestoreRest.ts
│   ├── gemini.ts
│   ├── pdfExtractor.ts
│   ├── routes.ts
│   ├── validators.ts
│   └── workspaceHelpers.ts
│
├── server.ts
├── package.json
├── .env.example
├── firebase-applet-config.json
├── firestore.rules
├── storage.rules
├── security_spec.md
└── README.md
```

---

## Getting Started

### Prerequisites

Ensure the following tools and accounts are available:

- Node.js (LTS recommended)
- npm
- Git
- Google Gemini API key
- Firebase project

### 1. Clone the Repository

```bash
git clone https://github.com/sweenijareddy14-glitch/ResearchAI.git
```

Navigate to the project directory:

```bash
cd ResearchAI
```

### 2. Install Dependencies

Install the root project dependencies and all workspace dependencies:

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the root directory.

Use `.env.example` as the configuration reference.

```env
# Gemini API
GEMINI_API_KEY=your_gemini_api_key

# Session Security
SESSION_SECRET=your_random_secret

# Server Configuration
PORT=3000
NODE_ENV=development
```

The application also supports optional Firebase configuration overrides and cross-application deployment URLs. Refer to `.env.example` for the complete list.

**Security Notice:** Never commit your actual `.env` file, API keys, service account credentials, or other private secrets to GitHub.

### 4. Run the Application

Start the development server:

```bash
npm run dev
```

The application will be available at:

```text
http://localhost:3000
```

The Express server integrates the three frontend applications through a unified development environment.

### 5. Build the Frontend Applications

To build all three frontend workspaces:

```bash
npm run build
```

### 6. Run TypeScript Checks

```bash
npm run lint
```

---

## Firebase & AI Integration

### Google Gemini API

Research AI uses the Google Gemini API to provide AI-powered conversations and research assistance.

The Gemini API key is accessed through the backend environment configuration.

```env
GEMINI_API_KEY=your_gemini_api_key
```

The API key must remain on the server side and should never be exposed in frontend code.

### Firebase Services

Firebase provides the application's authentication and data infrastructure.

The project includes integrations for:

- Firebase Authentication
- Cloud Firestore
- Firebase Storage

Firebase configuration is provided through `firebase-applet-config.json`, with optional environment variable overrides.

**Storage note:** Firebase Storage requires the Blaze billing plan for bucket usage under Google's current requirements. Storage functionality therefore requires appropriate billing and bucket configuration.

---

## Security

Research AI incorporates several security measures:

- Firestore security rules for user-specific data access.
- Authentication checks for protected operations.
- Backend request validation.
- Secure session cookie handling.
- Environment-based secret management.
- Document upload size validation.
- Server-side Gemini API integration.

Security configuration and specifications are maintained in:

- `firestore.rules`
- `storage.rules`
- `security_spec.md`

---

## Future Enhancements

- Advanced academic research workflows.
- Enhanced research paper summarization.
- Improved document organization.
- Expanded research discovery capabilities.
- Additional AI-powered academic tools.
- Enhanced collaboration and workspace features.

---

## Developer

**Sweenija Reddy**

Computer Science & Data Science
Sai University

GitHub: [@sweenijareddy14-glitch](https://github.com/sweenijareddy14-glitch)

---

## License

This project is currently maintained as a personal software development project.

License and usage permissions can be defined separately as the project evolves.

---

\<p align="center">
&#x20; \<strong>RESEARCH AI\</strong>\<br/>
&#x20; Making academic research more intelligent, accessible, and organized.
\</p>
