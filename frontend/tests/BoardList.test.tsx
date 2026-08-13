import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { BoardList } from "../src/pages/BoardList";
import { useAuthStore } from "../src/state/auth";
import { api } from "../src/api";

vi.mock("../src/api", () => ({
  api: { listBoards: vi.fn(), createBoard: vi.fn(), logout: vi.fn() },
}));

const navigateSpy = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateSpy };
});

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().setSession({ id: "u1", email: "a@example.com" }, "token", "refresh");
});

function renderBoardList() {
  return render(
    <MemoryRouter>
      <BoardList />
    </MemoryRouter>
  );
}

describe("BoardList", () => {
  it("shows an empty state when there are no boards", async () => {
    vi.mocked(api.listBoards).mockResolvedValue({ boards: [] });
    renderBoardList();
    expect(await screen.findByText(/no boards yet/i)).toBeInTheDocument();
  });

  it("renders fetched boards", async () => {
    vi.mocked(api.listBoards).mockResolvedValue({
      boards: [
        { id: "b1", ownerId: "u1", title: "Sprint 1", createdAt: "2026-01-01" },
        { id: "b2", ownerId: "u1", title: "Sprint 2", createdAt: "2026-01-02" },
      ],
    });
    renderBoardList();
    expect(await screen.findByText("Sprint 1")).toBeInTheDocument();
    expect(screen.getByText("Sprint 2")).toBeInTheDocument();
  });

  it("creates a board and navigates to it", async () => {
    vi.mocked(api.listBoards).mockResolvedValue({ boards: [] });
    vi.mocked(api.createBoard).mockResolvedValue({
      board: { id: "new-board", ownerId: "u1", title: "New Board", createdAt: "2026-01-01" },
    });

    renderBoardList();
    await screen.findByText(/no boards yet/i);

    await userEvent.type(screen.getByPlaceholderText(/new board title/i), "New Board");
    await userEvent.click(screen.getByRole("button", { name: /create board/i }));

    await waitFor(() => expect(api.createBoard).toHaveBeenCalledWith("New Board"));
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/boards/new-board"));
  });

  it("logs out and navigates to /login", async () => {
    vi.mocked(api.listBoards).mockResolvedValue({ boards: [] });
    vi.mocked(api.logout).mockResolvedValue(undefined);

    renderBoardList();
    await screen.findByText(/no boards yet/i);
    await userEvent.click(screen.getByRole("button", { name: /log out/i }));

    await waitFor(() => expect(useAuthStore.getState().accessToken).toBeNull());
    expect(navigateSpy).toHaveBeenCalledWith("/login");
  });
});
