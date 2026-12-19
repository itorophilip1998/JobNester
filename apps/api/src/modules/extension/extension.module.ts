import { Module } from "@nestjs/common";
import { ExtensionController } from "./extension.controller.js";

@Module({ controllers: [ExtensionController] })
export class ExtensionModule {}
