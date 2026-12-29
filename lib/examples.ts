/** Questions to click for the datasheets that come with the project. For all others, see suggest.ts. */

export const EXAMPLES: Record<string, string[]> = {
  bme280: ["What is the maximum supply voltage?", "What is the I²C address when SDO is connected to GND?", "How accurate is the temperature reading at -30 °C?", "What is the chip ID?"],
  tps62840: ["What input voltage range does it support?", "What is the thermal resistance of the DGR package?", "How much current does it draw in shutdown?", "What is the maximum output current?"],
  stm32f411: ["What is the maximum CPU frequency?", "What is the absolute maximum supply voltage?", "What is the maximum junction temperature?", "How much flash memory does it have?"],
  rp2350: ["How much on-chip SRAM does it have?", "How many GPIO pins does the RP2350B have?", "What is the absolute maximum IOVDD voltage?", "How much OTP storage is there?"],
};
