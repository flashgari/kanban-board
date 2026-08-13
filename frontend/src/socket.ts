import { io, type Socket } from "socket.io-client";
import { useAuthStore } from "./state/auth";

export function createBoardSocket(): Socket {
  const { accessToken } = useAuthStore.getState();
  return io({ auth: { token: accessToken }, transports: ["websocket"] });
}
