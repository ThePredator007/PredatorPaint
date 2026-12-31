declare module 'paper/dist/paper-core' {
  class Size {
    constructor(width: number, height: number);
    width: number;
    height: number;
  }
  class Point {
    constructor(x: number, y: number);
    x: number;
    y: number;
  }
  class Rectangle {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  class PathItem {
    bounds: Rectangle;
    pathData: string;
    clockwise: boolean;
    translate(delta: Point): void;
    scale(hor: number, ver?: number, center?: Point): void;
    rotate(angle: number, center?: Point): void;
    unite(path: PathItem): PathItem;
    subtract(path: PathItem): PathItem;
    intersect(path: PathItem): PathItem;
    exclude(path: PathItem): PathItem;
    remove(): boolean;
  }
  class Path extends PathItem {
    constructor(pathData?: string);
  }
  class CompoundPath extends PathItem {
    constructor(pathData?: string);
  }
  class Project {
    clear(): void;
  }
  class PaperScope {
    Size: typeof Size;
    Point: typeof Point;
    Path: typeof Path;
    CompoundPath: typeof CompoundPath;
    project: Project;
    setup(size: Size): void;
  }
  const paper: {
    PaperScope: typeof PaperScope;
  };
  export default paper;
}
