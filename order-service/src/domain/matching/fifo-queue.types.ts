export interface QueueNode<T> {
  value: T;
  next?: QueueNode<T>;
}
