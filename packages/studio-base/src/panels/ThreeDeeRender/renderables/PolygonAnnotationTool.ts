// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
import * as THREE from "three";

import { Label } from "@foxglove/three-text";

import type { IRenderer } from "../IRenderer";
import { Renderable } from "../Renderable";
import { SceneExtension } from "../SceneExtension";
import { LATE_RENDER_ORDER, FixedSizeMeshMaterial } from "./MeasurementTool";

type AnnotationState = "idle" | "placing-points" | "completed";

/**
 * 多边形标注工具，允许用户通过右键点击创建多边形标注
 */
export class PolygonAnnotationTool extends Renderable {
  public static readonly extensionId = "foxglove.PolygonAnnotationTool";

  #points: THREE.Vector3[] = [];
  #state: AnnotationState = "idle";
  
  #line: THREE.Line;
  #lineOccluded: THREE.Line;
  #linePositionAttribute: THREE.BufferAttribute;
  #pointMarkers: THREE.Mesh[] = [];
  #pointMarkerMaterial: FixedSizeMeshMaterial;
  
  #polygon: THREE.Mesh;
  #polygonMaterial: THREE.MeshBasicMaterial;
  
  #label: Label;
  #cursorPoint: THREE.Vector3 | undefined;
  
  constructor(renderer: IRenderer, name: string = PolygonAnnotationTool.extensionId) {
    super(name, renderer);
    
    // 初始化线段材质
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0xff0000, linewidth: 2 });
    const lineOccludedMaterial = new THREE.LineBasicMaterial({ 
      color: 0xff0000, 
      linewidth: 2, 
      opacity: 0.3, 
      transparent: true 
    });
    
    // 初始化点材质
    this.#pointMarkerMaterial = new FixedSizeMeshMaterial({ color: 0xff0000 });
    
    // 初始化线段几何体和属性
    this.#linePositionAttribute = new THREE.BufferAttribute(new Float32Array(100 * 3), 3);
    
    // 初始化线段对象
    this.#line = new THREE.Line(
      new THREE.BufferGeometry().setAttribute("position", this.#linePositionAttribute),
      lineMaterial
    );
    this.#lineOccluded = new THREE.Line(
      new THREE.BufferGeometry().setAttribute("position", this.#linePositionAttribute.clone()),
      lineOccludedMaterial
    );
    
    // 初始化多边形材质
    this.#polygonMaterial = new THREE.MeshBasicMaterial({
      color: 0xff0000,
      opacity: 0.3,
      transparent: true,
      side: THREE.DoubleSide
    });
    
    // 初始化多边形网格
    this.#polygon = new THREE.Mesh(
      new THREE.BufferGeometry(),
      this.#polygonMaterial
    );
    
    // 获取标签
    this.#label = renderer.labelPool.acquire();
    this.#label.visible = false;
    this.#label.setBillboard(true);
    this.#label.setSizeAttenuation(false);
    this.#label.setLineHeight(12);
    this.#label.setColor(1, 0, 0);
    
    // 设置渲染顺序，确保在其他对象上方
    this.#label.renderOrder = LATE_RENDER_ORDER;
    this.#label.material.depthTest = false;
    this.#label.material.depthWrite = false;
    this.#label.material.transparent = true;
    
    this.#lineOccluded.renderOrder = LATE_RENDER_ORDER;
    this.#polygon.renderOrder = LATE_RENDER_ORDER;
    this.#polygon.material.depthTest = false;
    
    // 禁用拾取，避免干扰其他交互
    this.#line.userData.picking = false;
    this.#lineOccluded.userData.picking = false;
    this.#polygon.userData.picking = false;
    
    // 添加到场景
    this.add(this.#line);
    this.add(this.#lineOccluded);
    this.add(this.#polygon);
    this.add(this.#label);
    
    // 注册事件处理
    renderer.input.addEventListener("contextmenu", this.#handleContextMenu);
    renderer.input.addEventListener("pointermove", this.#handlePointerMove);
    renderer.input.addEventListener("keydown", this.#handleKeyDown);
  }
  
  public dispose(): void {
    // 清理事件监听器
    this.renderer.input.removeEventListener("contextmenu", this.#handleContextMenu);
    this.renderer.input.removeEventListener("pointermove", this.#handlePointerMove);
    this.renderer.input.removeEventListener("keydown", this.#handleKeyDown);
    
    // 清理点标记
    this.#pointMarkers.forEach(marker => this.remove(marker));
    this.#pointMarkers = [];
    
    // 释放标签
    this.renderer.labelPool.release(this.#label);
    
    super.dispose();
  }
  
  /**
   * 开始多边形标注
   */
  public startAnnotation(): void {
    this.#reset();
    this.#setState("placing-points");
    this.renderer.emit("foxglove.polygon-annotation-start");
  }
  
  /**
   * 停止多边形标注
   */
  public stopAnnotation(): void {
    this.#reset();
    this.renderer.emit("foxglove.polygon-annotation-end");
  }
  
  /**
   * 完成当前多边形
   */
  public completePolygon(): void {
    if (this.#points.length >= 3) {
      this.#setState("completed");
      this.#updatePolygonGeometry();
      this.#updateLabel();
    } else {
      // 如果点太少，重置标注
      this.#reset();
    }
  }
  
  public override startFrame(
    currentTime: bigint,
    renderFrameId: string,
    fixedFrameId: string,
  ): void {
    super.startFrame(currentTime, renderFrameId, fixedFrameId);
    
    // 更新点标记的大小
    this.#pointMarkerMaterial.uniforms.canvasSize!.value[0] = this.renderer.input.canvasSize.x;
    this.#pointMarkerMaterial.uniforms.canvasSize!.value[1] = this.renderer.input.canvasSize.y;
  }
  
  #setState(state: AnnotationState): void {
    this.#state = state;
    this.#updateDisplay();
  }
  
  #reset(): void {
    this.#points = [];
    this.#cursorPoint = undefined;
    
    // 清理点标记
    this.#pointMarkers.forEach(marker => this.remove(marker));
    this.#pointMarkers = [];
    
    this.#setState("idle");
  }
  
  #handleContextMenu = (event: MouseEvent) => {
    if (this.#state !== "placing-points") return;
    
    // 阻止默认右键菜单和冒泡
    event.preventDefault();
    event.stopPropagation();
    
    // 获取点击位置的世界坐标
    const cursorCoords = new THREE.Vector2(
      (event.clientX / this.renderer.input.canvasSize.x) * 2 - 1,
      -(event.clientY / this.renderer.input.canvasSize.y) * 2 + 1
    );
    
    const worldSpacePoint = this.renderer.input.getWorldSpacePoint(cursorCoords);
    if (!worldSpacePoint) return;
    
    // 检查是否是重复的点（点击第一个点完成多边形）
    if (this.#points.length >= 3 && this.#isPointNearStartPoint(worldSpacePoint)) {
      this.completePolygon();
      return;
    }
    
    // 添加点
    this.#points.push(worldSpacePoint.clone());
    
    // 创建点标记
    this.#createPointMarker(worldSpacePoint);
    
    // 更新显示
    this.#updateDisplay();
    
    // 如果已经有足够的点，显示提示信息
    if (this.#points.length >= 3) {
      this.#label.setText(`已添加 ${this.#points.length} 个点。按 Enter 完成或右键点击第一个点闭合多边形。`);
    }
  };
  
  #handlePointerMove = (event: PointerEvent) => {
    if (this.#state !== "placing-points") return;
    
    // 获取鼠标位置的世界坐标
    const cursorCoords = new THREE.Vector2(
      (event.clientX / this.renderer.input.canvasSize.x) * 2 - 1,
      -(event.clientY / this.renderer.input.canvasSize.y) * 2 + 1
    );
    
    const worldSpacePoint = this.renderer.input.getWorldSpacePoint(cursorCoords);
    if (worldSpacePoint) {
      this.#cursorPoint = worldSpacePoint.clone();
      this.#updateDisplay();
    }
  };
  
  #createPointMarker(position: THREE.Vector3): void {
    // 创建一个圆形点标记
    const geometry = new THREE.CircleGeometry(8, 16);
    const marker = new THREE.Mesh(geometry, this.#pointMarkerMaterial);
    marker.position.copy(position);
    marker.renderOrder = LATE_RENDER_ORDER;
    marker.userData.picking = false;
    
    this.add(marker);
    this.#pointMarkers.push(marker);
  }
  
  #updateDisplay(): void {
    if (this.#points.length === 0) {
      this.#line.visible = false;
      this.#lineOccluded.visible = false;
      this.#polygon.visible = false;
      this.#label.visible = this.#state === "placing-points";
      
      if (this.#state === "placing-points") {
      this.#label.setText("右键点击添加多边形的顶点。按 Esc 取消标注。");
      const center = this.renderer.input.canvasSize.clone().multiplyScalar(0.5);
      const worldCenter = this.renderer.input.getWorldSpacePoint(
        new THREE.Vector2(
          (center.x / this.renderer.input.canvasSize.x) * 2 - 1,
          -(center.y / this.renderer.input.canvasSize.y) * 2 + 1
        )
      );
      if (worldCenter) {
        this.#label.position.copy(worldCenter);
      }
    }
      return;
    }
    
    // 准备显示的点数组（包括当前鼠标位置作为临时点）
    const displayPoints = [...this.#points];
    if (this.#cursorPoint && this.#state === "placing-points") {
      displayPoints.push(this.#cursorPoint);
    }
    
    // 更新线段位置
    this.#linePositionAttribute.setDrawRange(0, displayPoints.length);
    this.#linePositionAttribute.array = new Float32Array(displayPoints.length * 3);
    
    displayPoints.forEach((point, index) => {
      this.#linePositionAttribute.setXYZ(index, point.x, point.y, point.z);
    });
    
    this.#linePositionAttribute.needsUpdate = true;
    
    // 复制到被遮挡的线段
    this.#lineOccluded.geometry.attributes.position.copy(this.#linePositionAttribute);
    this.#lineOccluded.computeLineDistances();
    
    // 显示线段
    this.#line.visible = true;
    this.#lineOccluded.visible = true;
    
    // 如果是已完成状态，显示多边形
    if (this.#state === "completed") {
      this.#polygon.visible = true;
    } else {
      this.#polygon.visible = false;
    }
    
    // 更新标签
    this.#updateLabel();
    
    this.renderer.queueAnimationFrame();
  }
  
  #updatePolygonGeometry(): void {
    if (this.#points.length < 3) return;
    
    // 创建多边形几何体
    const geometry = new THREE.BufferGeometry();
    const vertices = [];
    const indices = [];
    
    // 计算中心点
    const center = new THREE.Vector3();
    this.#points.forEach(point => center.add(point));
    center.divideScalar(this.#points.length);
    
    // 添加中心点
    vertices.push(center.x, center.y, center.z);
    
    // 添加多边形顶点
    this.#points.forEach(point => {
      vertices.push(point.x, point.y, point.z);
    });
    
    // 创建三角形索引
    for (let i = 1; i < this.#points.length; i++) {
      indices.push(0, i, i + 1);
    }
    indices.push(0, this.#points.length, 1); // 连接最后一个点和第一个点
    
    // 设置几何体属性
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    
    // 更新多边形网格
    this.#polygon.geometry.dispose();
    this.#polygon.geometry = geometry;
  }
  
  #handleKeyDown = (event: KeyboardEvent) => {
    if (this.#state !== "placing-points") return;
    
    switch (event.key) {
      case "Enter":
        // 完成多边形
        event.preventDefault();
        this.completePolygon();
        break;
      case "Escape":
        // 取消标注
        event.preventDefault();
        this.stopAnnotation();
        break;
      case "Backspace":
        // 删除最后一个点
        event.preventDefault();
        if (this.#points.length > 0) {
          const lastMarker = this.#pointMarkers.pop();
          if (lastMarker) {
            this.remove(lastMarker);
          }
          this.#points.pop();
          this.#updateDisplay();
        }
        break;
    }
  };
  
  #isPointNearStartPoint(point: THREE.Vector3, threshold: number = 0.1): boolean {
    if (this.#points.length === 0) return false;
    
    const startPoint = this.#points[0];
    return point.distanceTo(startPoint) <= threshold;
  }
  
  #updateLabel(): void {
    if (this.#points.length === 0) return;
    
    // 计算多边形中心点用于显示标签
    const center = new THREE.Vector3();
    this.#points.forEach(point => center.add(point));
    center.divideScalar(this.#points.length);
    
    this.#label.position.copy(center);
    this.#label.visible = true;
    
    if (this.#state === "completed") {
      const area = this.#calculatePolygonArea();
      this.#label.setText(`多边形 (${this.#points.length} 个点, 面积: ${area.toFixed(4)})`);
    } else if (this.#points.length >= 3) {
      this.#label.setText(`已添加 ${this.#points.length} 个点，按 Enter 完成或右键点击第一个点闭合多边形。`);
    } else if (this.#points.length === 1) {
      this.#label.setText(`已添加 1 个点，继续添加更多点。`);
    } else if (this.#points.length === 2) {
      this.#label.setText(`已添加 2 个点，再添加一个点即可形成多边形。`);
    }
  }
  
  #calculatePolygonArea(): number {
    // 简化的3D多边形面积计算（投影到XY平面）
    let area = 0;
    const n = this.#points.length;
    
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const xi = this.#points[i].x;
      const yi = this.#points[i].y;
      const xj = this.#points[j].x;
      const yj = this.#points[j].y;
      
      area += (xi * yj) - (xj * yi);
    }
    
    return Math.abs(area) * 0.5;
  }
}

// 扩展SceneExtension以包含多边形标注工具
declare module "../SceneExtension" {
  interface SceneExtensionMap {
    [PolygonAnnotationTool.extensionId]: PolygonAnnotationTool;
  }
}