import { anyApi } from 'convex/server';
import type { api as Api } from '../../convex/_generated/api';

// Both values are public by design. What they open is decided on the server.
export const CONVEX_URL = 'https://astute-ptarmigan-207.convex.cloud';
export const CLERK_KEY = 'pk_test_Ymxlc3NlZC1tYXJ0ZW4tMjI5Ni5jbGVyay5hY2NvdW50cy5kZXYk';
export const api = anyApi as unknown as typeof Api;
