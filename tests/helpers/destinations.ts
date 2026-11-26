import { getConfig } from '../config.js';
import { MockReceiver } from './mock-receiver.js';

let receiver: MockReceiver | null = null;

export interface DestinationUrls {
  post: string;
  status500: string;
  status400: string;
  delay15: string;
  anything: string;
}

export async function setupDestinations(): Promise<{
  urls: DestinationUrls;
  cleanup: () => Promise<void>;
}> {
  const config = getConfig();

  if (config.USE_HTTPBIN) {
    return {
      urls: {
        post: 'https://httpbin.org/post',
        status500: 'https://httpbin.org/status/500',
        status400: 'https://httpbin.org/status/400',
        delay15: 'https://httpbin.org/delay/15',
        anything: 'https://httpbin.org/anything',
      },
      cleanup: async () => {},
    };
  }

  if (!receiver) {
    receiver = new MockReceiver(config.MOCK_RECEIVER_PORT);
    await receiver.start();
  }

  const base = `http://127.0.0.1:${config.MOCK_RECEIVER_PORT}`;
  return {
    urls: {
      post: `${base}/post`,
      status500: `${base}/status/500`,
      status400: `${base}/status/400`,
      delay15: `${base}/delay/15`,
      anything: `${base}/anything`,
    },
    cleanup: async () => {
      if (receiver) {
        await receiver.stop();
        receiver = null;
      }
    },
  };
}
