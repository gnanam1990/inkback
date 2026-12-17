import { action, createLibrary, defineComponent, markReactive } from "@openuidev/lang-core";
import * as z from "zod/v4";

/**
 * Inkback's component library: the twelve components of the OpenUI 1.0 test library, with the
 * same names and positional order, plus three that only make sense on paper (Digits, BarChart,
 * Divider). Components carry no renderer here; the layout pass in layout.ts prints them.
 */

const bindableString = () => {
  const s = z.string().optional();
  markReactive(s);
  return s;
};

const anyChildren = () => z.array(z.any());

const Stack = defineComponent({
  name: "Stack",
  description: "Prints its children one after another. A row prints simple children side by side.",
  props: z.object({
    children: anyChildren().describe("Components in reading order"),
    direction: z.enum(["row", "column"]).optional(),
  }),
  component: null,
});

const Card = defineComponent({
  name: "Card",
  description: "A titled section, printed between rules",
  props: z.object({ title: z.string(), children: anyChildren().optional() }),
  component: null,
});

const Text = defineComponent({
  name: "Text",
  description: "A run of text. A heading prints double size.",
  props: z.object({ text: z.string(), variant: z.enum(["body", "heading"]).optional() }),
  component: null,
});

const Tag = defineComponent({
  name: "Tag",
  description: "A short label. Red prints white on black, green prints bold.",
  props: z.object({ text: z.string(), color: z.enum(["gray", "green", "red"]).optional() }),
  component: null,
});

const Metric = defineComponent({
  name: "Metric",
  description: "A label and a number on one line",
  props: z.object({ label: z.string(), value: z.number() }),
  component: null,
});

const Button = defineComponent({
  name: "Button",
  description: "A tick box. Ticking it on the printed receipt runs the action after read-back.",
  props: z.object({
    label: z.string(),
    action: action().optional(),
    variant: z.enum(["primary", "secondary"]).optional(),
  }),
  component: null,
});

const Form = defineComponent({
  name: "Form",
  description: "Groups its fields under a form name",
  props: z.object({ name: z.string(), children: anyChildren() }),
  component: null,
});

const Input = defineComponent({
  name: "Input",
  description: "A write-in box for short text",
  props: z.object({
    name: z.string(),
    placeholder: z.string().optional(),
    value: bindableString(),
    rules: z.record(z.string(), z.any()).optional(),
  }),
  component: null,
});

const SelectItem = defineComponent({
  name: "SelectItem",
  description: "One option of a Select",
  props: z.object({ value: z.string(), label: z.string() }),
  component: null,
});

const Select = defineComponent({
  name: "Select",
  description: "A list of bubbles; fill one in",
  props: z.object({
    name: z.string(),
    items: z.array(SelectItem.ref),
    value: bindableString(),
  }),
  component: null,
});

const Col = defineComponent({
  name: "Col",
  description: "One table column: a header and its cell values",
  props: z.object({ label: z.string(), data: z.array(z.any()).optional() }),
  component: null,
});

const Table = defineComponent({
  name: "Table",
  description: "A table built from columns, printed in fixed-width columns",
  props: z.object({ columns: z.array(Col.ref) }),
  component: null,
});

const Digits = defineComponent({
  name: "Digits",
  description: "A number written by filling one 0-9 bubble per digit place",
  props: z.object({
    name: z.string(),
    label: z.string(),
    count: z.number().int().min(1).max(6).optional().describe("Digit places, default 2"),
    value: bindableString(),
  }),
  component: null,
});

const BarChart = defineComponent({
  name: "BarChart",
  description: "Horizontal bars, printed as a raster image",
  props: z.object({ title: z.string(), labels: z.array(z.string()), values: z.array(z.number()) }),
  component: null,
});

const Divider = defineComponent({
  name: "Divider",
  description: "A printed rule",
  props: z.object({}),
  component: null,
});

export const COMPONENTS = [
  Stack, Card, Text, Tag, Metric, Button, Form, Input, Select, SelectItem, Table, Col,
  Digits, BarChart, Divider,
];

export const inkbackLibrary = createLibrary({ root: "Stack", components: COMPONENTS });

export type InkbackLibrary = typeof inkbackLibrary;
