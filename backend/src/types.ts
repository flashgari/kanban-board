export interface User {
  id: string;
  email: string;
}

export interface Board {
  id: string;
  ownerId: string;
  title: string;
  createdAt: string;
}

export interface List {
  id: string;
  boardId: string;
  title: string;
  position: string;
  createdAt: string;
}

export interface Card {
  id: string;
  listId: string;
  title: string;
  description: string;
  position: string;
  createdAt: string;
  updatedAt: string;
}

export interface BoardDetail extends Board {
  lists: (List & { cards: Card[] })[];
}
