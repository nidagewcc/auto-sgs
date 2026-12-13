/// <reference types="vite/client" />

declare global {
  interface Window {
    AutoSGSControlConfig?: {
      url: string;
      token: string;
    };
  }
}

export {};
