import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthRedirectUrl,
  buildChatRedirectUrl,
  getAuthBaseUrl,
  getChatBaseUrl,
  isCrossOriginUrl,
} from './urls';

test('URL helpers never fall back to localhost in production', () => {
  const auth = getAuthBaseUrl({ VITE_AUTH_URL: '', PROD: true });
  const chat = getChatBaseUrl({ VITE_CHAT_URL: '', PROD: true });
  assert.equal(auth, '/auth');
  assert.equal(chat, '/chat');
  assert.equal(auth.includes('localhost'), false);
  assert.equal(chat.includes('localhost'), false);

  const authWithLocalhostEnv = getAuthBaseUrl({
    VITE_AUTH_URL: 'http://localhost:3001',
    PROD: true,
  });
  const chatWithLocalhostEnv = getChatBaseUrl({
    VITE_CHAT_URL: 'http://localhost:3002',
    PROD: true,
  });
  assert.equal(authWithLocalhostEnv, '/auth');
  assert.equal(chatWithLocalhostEnv, '/chat');
});

test('URL helpers normalize configured deployment URLs', () => {
  const env = {
    VITE_AUTH_URL: 'https://auth.research-app.example/',
    VITE_CHAT_URL: 'https://workspace.research-app.example/',
    PROD: true,
  };
  assert.equal(
    buildAuthRedirectUrl('signin', undefined, env),
    'https://auth.research-app.example/?mode=signin'
  );
  assert.equal(
    buildAuthRedirectUrl('signup', undefined, env),
    'https://auth.research-app.example/?mode=signup'
  );
  assert.equal(
    buildChatRedirectUrl('ticket123', env),
    'https://workspace.research-app.example/?handoff=ticket123'
  );
});

test('isCrossOriginUrl detects separate deployment origins', () => {
  assert.equal(isCrossOriginUrl('/chat/', 'https://app.example.com'), false);
  assert.equal(
    isCrossOriginUrl('https://chat.example.com', 'https://app.example.com'),
    true
  );
  assert.equal(
    isCrossOriginUrl('https://app.example.com/chat', 'https://app.example.com'),
    false
  );
});
