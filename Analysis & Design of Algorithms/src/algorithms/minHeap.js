/**
 * Binary Min-Heap priority queue optimized for Dijkstra's algorithm.
 * Stores items as { node, distance } and orders by smallest distance.
 */
export class MinHeap {
  constructor() {
    this.heap = [];
  }

  /** Number of elements currently in the heap. */
  get size() {
    return this.heap.length;
  }

  /** Returns true when no elements remain in the heap. */
  isEmpty() {
    return this.heap.length === 0;
  }

  /** Inserts an item and restores the min-heap invariant in O(log N). */
  push(item) {
    this.heap.push(item);
    this.#bubbleUp(this.heap.length - 1);
  }

  /** Removes and returns the minimum-distance item in O(log N). */
  pop() {
    if (this.heap.length === 0) {
      return null;
    }

    const min = this.heap[0];
    const last = this.heap.pop();

    if (this.heap.length > 0) {
      this.heap[0] = last;
      this.#sinkDown(0);
    }

    return min;
  }

  #bubbleUp(index) {
    const item = this.heap[index];
    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      const parent = this.heap[parentIndex];
      if (item.distance >= parent.distance) {
        break;
      }
      this.heap[index] = parent;
      index = parentIndex;
    }
    this.heap[index] = item;
  }

  #sinkDown(index) {
    const length = this.heap.length;
    const item = this.heap[index];

    while (true) {
      const leftIndex = (index << 1) + 1;
      const rightIndex = leftIndex + 1;
      let smallestIndex = index;

      if (leftIndex < length && this.heap[leftIndex].distance < this.heap[smallestIndex].distance) {
        smallestIndex = leftIndex;
      }
      if (rightIndex < length && this.heap[rightIndex].distance < this.heap[smallestIndex].distance) {
        smallestIndex = rightIndex;
      }

      if (smallestIndex === index) {
        break;
      }

      this.heap[index] = this.heap[smallestIndex];
      this.heap[smallestIndex] = item;
      index = smallestIndex;
    }
  }
}
